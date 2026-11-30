#!/usr/bin/env bash
set -Eeuo pipefail

# Deploy application image theo release manifest trên một node K3s.
# Input là file không chứa secret gồm RELEASE_SHA, CHANGED_SERVICES và
# IMAGE_<SERVICE>. Output là rollout tuần tự, smoke test và release record.
# Script không apply Kafka/Keycloak, không chạm Kubernetes Secret runtime.
# Khi rollout hoặc smoke test lỗi, khôi phục image Deployment và cấu hình lịch Forecast đã đổi.

NAMESPACE="${NAMESPACE:-bin-ecommerce-app}"
RELEASE_ROOT="${RELEASE_ROOT:-/opt/bin-ecommerce/releases}"
RELEASE_ENV_FILE="${RELEASE_ENV_FILE:-/tmp/bin-ecommerce-release.env}"
K3S_MANIFEST_PATH="${K3S_MANIFEST_PATH:-/opt/bin-ecommerce/k8s}"
ROLLOUT_TIMEOUT="${ROLLOUT_TIMEOUT:-180s}"
AI_ROLLOUT_TIMEOUT="${AI_ROLLOUT_TIMEOUT:-600s}"
SMOKE_MAX_TIME="${SMOKE_MAX_TIME:-20}"
SMOKE_RETRY_COUNT="${SMOKE_RETRY_COUNT:-4}"
SMOKE_RETRY_DELAY="${SMOKE_RETRY_DELAY:-2}"
SMOKE_RETRY_MAX_TIME="${SMOKE_RETRY_MAX_TIME:-45}"
KAFKA_NAMESPACE="${KAFKA_NAMESPACE:-bin-ecommerce-data}"
KAFKA_POD="${KAFKA_POD:-kafka-0}"
KAFKA_CLI="${KAFKA_CLI:-/opt/kafka/bin/kafka-topics.sh}"
FORECAST_CRONJOB="bin-ecommerce-seller-forecast"
FORECAST_CRON_MANIFEST="$K3S_MANIFEST_PATH/apps/seller-service/forecast-cronjob.yaml"
FORECAST_RELEASE_ANNOTATION="forecast.bin-ecommerce.site/release-managed"

if [[ ! -f "$RELEASE_ENV_FILE" ]]; then
  echo "Release env file not found: $RELEASE_ENV_FILE" >&2
  exit 1
fi

# File này do workflow tạo từ service name/image đã validate. Vẫn validate lại
# ở server để file upload lỗi không thể chạy lệnh ngoài dự kiến.
set -a
# shellcheck disable=SC1090
source "$RELEASE_ENV_FILE"
set +a

: "${RELEASE_SHA:?RELEASE_SHA is required}"
: "${CHANGED_SERVICES:?CHANGED_SERVICES is required}"
AI_WORKERS_CREATED="${AI_WORKERS_CREATED:-false}"
AI_API_APPLIED=false

if [[ "$AI_WORKERS_CREATED" != true && "$AI_WORKERS_CREATED" != false ]]; then
  echo "AI_WORKERS_CREATED must be true or false." >&2
  exit 1
fi

if [[ ! "$RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "RELEASE_SHA must be a full lowercase Git SHA." >&2
  exit 1
fi

declare -a DEPLOY_ORDER=(
  auth-service
  catalog-service
  product-service
  cart-service
  shipping-service
  order-service
  seller-service
  media-service
  notification-service
  recommendation-service
  ai-service
  api-gateway
)

declare -A ALLOWED_SERVICE=()
for service in "${DEPLOY_ORDER[@]}"; do
  ALLOWED_SERVICE["$service"]=1
done

declare -a CHANGED=()
IFS=',' read -r -a requested_services <<< "$CHANGED_SERVICES"
for service in "${requested_services[@]}"; do
  [[ -n "$service" ]] || continue
  if [[ -z "${ALLOWED_SERVICE[$service]:-}" ]]; then
    echo "Unsupported application service: $service" >&2
    exit 1
  fi
  CHANGED+=("$service")
done

if (( ${#CHANGED[@]} == 0 )); then
  echo "No backend application image needs deployment."
  exit 0
fi

kubectl() {
  sudo k3s kubectl "$@"
}

image_variable() {
  local service="$1"
  local variable="IMAGE_${service//-/_}"
  printf '%s' "${!variable:-}"
}

validate_image() {
  local service="$1"
  local image
  image="$(image_variable "$service")"
  if [[ ! "$image" =~ ^ghcr\.io/daongocanh25092004/bin-ecommerce-${service}:[0-9a-f]{40}$ ]]; then
    echo "Invalid image reference for $service." >&2
    exit 1
  fi
}

# Đảm bảo broker đã có leader cho các topic mà producer/consumer dùng trước khi rollout application.
# Hàm chỉ tạo topic còn thiếu với cấu hình single-broker của demo; không xóa hoặc thay đổi topic đã có dữ liệu.
ensure_kafka_topics() {
  local topics=(
    "notification.otp-requested"
    "user.status-changed"
    "user.role-changed"
    "order.created"
    "order.cancelled"
    "order.delivery.awaiting_confirmation"
    "order.delivery.confirmed"
    "order.delivery.issue_reported"
    "order.delivery.auto_confirmed"
    "order.purchase.completed"
    "order.purchase.returned"
    "return.requested"
    "return.approved"
    "return.rejected"
    "return.cancelled"
    "return.in_transit"
    "return.received"
    "return.inspection.passed"
    "return.inspection.failed"
    "review.created"
    "review.updated"
    "seller.application-submitted"
    "seller.application-approved"
    "seller.application-rejected"
    "seller.shop-profile-change-requested"
    "seller.shop-profile-change-approved"
    "seller.shop-profile-change-rejected"
    "shipment.status.updated"
    "recommendation.interaction.recorded"
    "recommendation.product-embedding.requested.v1"
    "recommendation.product-embedding.generated.v1"
    "recommendation.product-embedding.dlq.v1"
    "recommendation.interactions.v1"
    "recommendation.interactions.dlq.v1"
    "recommendation.catalog.dlq.v1"
    "recommendation.purchase.dlq.v1"
    "recommendation.relations.dlq.v1"
    "ai.image-optimization.requested.v1"
    "ai.image-optimization.dlq.v1"
  )

  echo "Checking Kafka broker readiness..."
  kubectl -n "$KAFKA_NAMESPACE" wait --for=condition=ready "pod/$KAFKA_POD" --timeout=120s
  if ! kubectl -n "$KAFKA_NAMESPACE" exec "$KAFKA_POD" -- test -x "$KAFKA_CLI"; then
    echo "Kafka CLI not found or not executable: $KAFKA_CLI" >&2
    kubectl -n "$KAFKA_NAMESPACE" exec "$KAFKA_POD" -- sh -c 'command -v kafka-topics.sh || true' >&2
    return 1
  fi

  for topic in "${topics[@]}"; do
    if kubectl -n "$KAFKA_NAMESPACE" exec "$KAFKA_POD" -- "$KAFKA_CLI" \
      --bootstrap-server localhost:9092 --describe --topic "$topic" >/dev/null 2>&1; then
      continue
    fi

    echo "Creating missing Kafka topic: $topic"
    if ! create_output="$(kubectl -n "$KAFKA_NAMESPACE" exec "$KAFKA_POD" -- "$KAFKA_CLI" \
      --bootstrap-server localhost:9092 \
      --create --if-not-exists --topic "$topic" --partitions 1 --replication-factor 1 2>&1)"; then
      echo "Kafka topic creation failed for $topic:" >&2
      echo "$create_output" >&2
      kubectl -n "$KAFKA_NAMESPACE" logs "$KAFKA_POD" --tail=80 >&2 || true
      return 1
    fi
    if ! kubectl -n "$KAFKA_NAMESPACE" exec "$KAFKA_POD" -- "$KAFKA_CLI" \
      --bootstrap-server localhost:9092 --describe --topic "$topic" >/dev/null 2>&1; then
      echo "Kafka topic exists but has no healthy leader: $topic" >&2
      kubectl -n "$KAFKA_NAMESPACE" exec "$KAFKA_POD" -- "$KAFKA_CLI" \
        --bootstrap-server localhost:9092 --describe --topic "$topic" >&2 || true
      return 1
    fi
  done

  echo "Kafka topics are ready."
}

for service in "${CHANGED[@]}"; do
  validate_image "$service"
done

if [[ " ${CHANGED[*]} " == *" seller-service "* && ! -f "$FORECAST_CRON_MANIFEST" ]]; then
  echo "Seller Forecast manifest not found: $FORECAST_CRON_MANIFEST" >&2
  exit 1
fi

# Fail fast ở hạ tầng message broker để không rollout từng service rồi timeout dây chuyền.
ensure_kafka_topics

# Validate kustomization trước khi đổi image. Base giữ raw manifest cũ ở
# infra/k8s/{apps,config,ingress}; bước này không apply data infrastructure.
if [[ -f "$K3S_MANIFEST_PATH/overlays/production/kustomization.yaml" ]]; then
  kubectl kustomize --load-restrictor LoadRestrictionsNone \
    "$K3S_MANIFEST_PATH/overlays/production" >/dev/null
fi

# Cập nhật ConfigMap chứa URL public và DNS nội bộ trước khi rollout image mới.
# Secret runtime vẫn do server quản lý riêng và không được ghi vào repository.
sync_application_config() {
  local config_manifest="$K3S_MANIFEST_PATH/config/internal-services.yaml"

  [[ -f "$config_manifest" ]] || {
    echo "Production application ConfigMap not found: $config_manifest" >&2
    return 1
  }

  kubectl apply -f "$config_manifest" >/dev/null
}

sync_application_config

release_dir="$RELEASE_ROOT/$RELEASE_SHA"
previous_file="$release_dir/previous-images.env"
current_file="$RELEASE_ROOT/current-release.env"
applied_file="$release_dir/applied-services.txt"
sudo mkdir -p "$release_dir"
sudo rm -f "$previous_file" "$applied_file"

declare -a APPLIED=()
PREPULL_POD=""
FORECAST_CRON_TOUCHED=false
FORECAST_PREVIOUS_SPEC=""
FORECAST_PREVIOUS_MANAGED=""

# AI image dùng chung một image nhưng có ba workload runtime độc lập.
# Cập nhật đồng thời để job không bị ghi vào outbox mà thiếu relay/worker xử lý.
deployment_targets() {
  local service="$1"
  if [[ "$service" == "ai-service" ]]; then
    printf '%s\n' \
      "bin-ecommerce-ai-service" \
      "bin-ecommerce-ai-image-worker" \
      "bin-ecommerce-ai-outbox-relay"
    return
  fi
  printf 'bin-ecommerce-%s\n' "$service"
}

rollout_timeout_for() {
  local service="$1"
  if [[ "$service" == "ai-service" ]]; then
    printf '%s' "$AI_ROLLOUT_TIMEOUT"
    return
  fi
  printf '%s' "$ROLLOUT_TIMEOUT"
}

diagnose_rollout_failure() {
  local deployment="$1"
  local selector

  echo "Rollout diagnostics for $deployment:" >&2
  kubectl -n "$NAMESPACE" describe deployment "$deployment" >&2 || true
  kubectl -n "$NAMESPACE" get deployment "$deployment" \
    -o jsonpath='{range $key,$value := .spec.selector.matchLabels}{$key}={$value},{end}' \
    2>/dev/null | sed 's/,$//' > "/tmp/bin-ecommerce-selector-$$" || true
  selector="$(sudo cat "/tmp/bin-ecommerce-selector-$$" 2>/dev/null || true)"
  sudo rm -f "/tmp/bin-ecommerce-selector-$$"
  if [[ -n "$selector" ]]; then
    kubectl -n "$NAMESPACE" get pods -l "$selector" -o wide >&2 || true
  fi
  kubectl -n "$NAMESPACE" get events --sort-by=.lastTimestamp | tail -80 >&2 || true
}

cleanup_prepull_pod() {
  if [[ -n "$PREPULL_POD" ]]; then
    kubectl -n "$NAMESPACE" delete pod "$PREPULL_POD" \
      --ignore-not-found --grace-period=0 --force >/dev/null 2>&1 || true
    PREPULL_POD=""
  fi
}

prepull_ai_image() {
  local image="$1"
  local short_sha="${RELEASE_SHA:0:12}"

  echo "Pre-pulling AI image once before creating API and worker pods..."
  cleanup_prepull_pod
  PREPULL_POD="bin-ecommerce-ai-prepull-$short_sha"
  cat <<EOF | kubectl -n "$NAMESPACE" apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: $PREPULL_POD
  labels:
    app.kubernetes.io/name: bin-ecommerce-ai-prepull
    app.kubernetes.io/part-of: bin-ecommerce
spec:
  restartPolicy: Never
  imagePullSecrets:
    - name: ghcr-pull-secret
  containers:
    - name: prepull
      image: $image
      imagePullPolicy: IfNotPresent
      command: ["python", "-c", "import time; time.sleep(30)"]
      resources:
        requests:
          cpu: 10m
          memory: 32Mi
        limits:
          cpu: 50m
          memory: 64Mi
EOF

  if ! kubectl -n "$NAMESPACE" wait --for=condition=ready \
    "pod/$PREPULL_POD" --timeout="$AI_ROLLOUT_TIMEOUT"; then
    echo "AI image pre-pull failed for $image." >&2
    kubectl -n "$NAMESPACE" describe pod "$PREPULL_POD" >&2 || true
    kubectl -n "$NAMESPACE" logs "$PREPULL_POD" --all-containers --tail=100 >&2 || true
    return 1
  fi

  cleanup_prepull_pod
}

# Container name của workload AI dùng chung để cập nhật và rollback cùng một image.
container_name() {
  local service="$1"
  if [[ "$service" == "ai-service" ]]; then
    printf 'ai-service'
    return
  fi
  printf '%s' "$service"
}

# Nhận diện workload được tạo trong chính release này để rollback bằng cách xóa,
# không cố khôi phục một image cũ vốn chưa từng tồn tại trước deployment.
is_created_ai_worker() {
  [[ "$AI_WORKERS_CREATED" == true ]] && {
    [[ "$1" == "bin-ecommerce-ai-image-worker" || "$1" == "bin-ecommerce-ai-outbox-relay" ]]
  }
}

# Tạo cặp worker chỉ sau khi preflight Kafka/Kustomize và rollback trap đã sẵn sàng.
# Deployment đã tồn tại không bị apply lại để giữ nguyên cấu hình cũ trong phạm vi release image.
ensure_ai_worker_deployments() {
  local manifest="$K3S_MANIFEST_PATH/apps/ai-service/workers.yaml"
  local worker_exists=false
  local relay_exists=false

  [[ -f "$manifest" ]] || {
    echo "AI worker manifest not found: $manifest" >&2
    return 1
  }

  if kubectl -n "$NAMESPACE" get deployment bin-ecommerce-ai-image-worker >/dev/null 2>&1; then
    worker_exists=true
  fi
  if kubectl -n "$NAMESPACE" get deployment bin-ecommerce-ai-outbox-relay >/dev/null 2>&1; then
    relay_exists=true
  fi

  if [[ "$worker_exists" == false && "$relay_exists" == false ]]; then
    # Đánh dấu trước apply để partial create vẫn được dọn khi kubectl trả lỗi.
    AI_WORKERS_CREATED=true
    kubectl apply -f "$manifest"
  elif [[ "$worker_exists" != "$relay_exists" ]]; then
    echo "AI worker deployments are partially installed; refusing unsafe rollout." >&2
    return 1
  fi
}

# Phục hồi đúng revision của lịch nếu apply đã bắt đầu. CronJob mới tạo trong release lỗi được dọn riêng.
rollback_forecast_cronjob() {
  if [[ "$FORECAST_CRON_TOUCHED" != true ]]; then return 0; fi
  if [[ -z "$FORECAST_PREVIOUS_SPEC" ]]; then
    kubectl -n "$NAMESPACE" delete cronjob "$FORECAST_CRONJOB" --ignore-not-found >/dev/null
    return
  fi

  local marker=null
  if [[ "$FORECAST_PREVIOUS_MANAGED" == true ]]; then marker='"true"'; fi
  kubectl -n "$NAMESPACE" patch cronjob "$FORECAST_CRONJOB" --type=json \
    -p "[{\"op\":\"replace\",\"path\":\"/spec\",\"value\":$FORECAST_PREVIOUS_SPEC}]" >/dev/null
  kubectl -n "$NAMESPACE" patch cronjob "$FORECAST_CRONJOB" --type=merge \
    -p "{\"metadata\":{\"annotations\":{\"$FORECAST_RELEASE_ANNOTATION\":$marker}}}" >/dev/null
}

# Dùng cùng nhánh khôi phục cho lỗi Bash tự bắt lẫn lỗi rollout đã thu thập chẩn đoán.
# Khôi phục lịch trước Deployment để lượt kế tiếp tham chiếu đúng image của release cũ.
rollback() {
  local failure_code="$1"
  trap - ERR
  set +e
  echo "Deployment failed; rolling back changed Deployments..." >&2
  cleanup_prepull_pod
  rollback_forecast_cronjob

  if [[ -f "$previous_file" ]]; then
    while IFS=$'\t' read -r deployment container previous_image; do
      [[ -n "$deployment" && -n "$container" && -n "$previous_image" ]] || continue
      if [[ "$deployment" == "bin-ecommerce-ai-service" && "$AI_API_APPLIED" == true ]]; then
        # Manifest đổi cả env và image; undo khôi phục cùng một Pod template cũ.
        kubectl -n "$NAMESPACE" rollout undo "deployment/$deployment" >/dev/null
      else
        kubectl -n "$NAMESPACE" set image \
          "deployment/$deployment" \
          "$container=$previous_image" >/dev/null
      fi
    done < <(sudo cat "$previous_file")

    for deployment in "${APPLIED[@]}"; do
      if is_created_ai_worker "$deployment"; then
        continue
      fi
      kubectl -n "$NAMESPACE" rollout status \
        "deployment/$deployment" --timeout="$ROLLOUT_TIMEOUT" >/dev/null
    done
  fi

  if [[ "$AI_WORKERS_CREATED" == true ]]; then
    kubectl -n "$NAMESPACE" delete deployment \
      bin-ecommerce-ai-image-worker \
      bin-ecommerce-ai-outbox-relay \
      --ignore-not-found >/dev/null
  fi

  echo "Rollback attempted for release $RELEASE_SHA." >&2
  exit "$failure_code"
}

trap 'rollback "$?"' ERR

# Kiểm tra đúng endpoint nội bộ của model sau rollout; health chung không xác nhận artifact.
assert_ai_ranking_ready() {
  kubectl -n "$NAMESPACE" exec deployment/bin-ecommerce-ai-service -- python -c '
import json, os, urllib.request
request = urllib.request.Request(
    "http://127.0.0.1:3009/api/v1/ranking/status",
    headers={"x-internal-service-token": os.environ["INTERNAL_SERVICE_TOKEN"]},
)
with urllib.request.urlopen(request, timeout=10) as response:
    status = json.load(response)
expected = os.environ["RANKING_MODEL_VERSION"]
raise SystemExit(0 if status.get("ready") is True and status.get("modelVersion") == expected and status.get("featureCount") == 9 else 1)
'
}

for service in "${DEPLOY_ORDER[@]}"; do
  [[ " ${CHANGED[*]} " == *" $service "* ]] || continue

  image="$(image_variable "$service")"
  container="$(container_name "$service")"

  if [[ "$service" == "ai-service" ]]; then
    [[ -f "$K3S_MANIFEST_PATH/apps/ai-service/deployment.yaml" ]] || {
      echo "AI Service manifest not found in release." >&2
      rollback 1
    }
    prepull_ai_image "$image"
    ensure_ai_worker_deployments
  fi

  declare -a SERVICE_DEPLOYMENTS=()
  while IFS= read -r deployment; do
    [[ -n "$deployment" ]] || continue
    previous_image="$(kubectl -n "$NAMESPACE" get deployment "$deployment" \
      -o jsonpath='{.spec.template.spec.containers[0].image}')"
    [[ -n "$previous_image" ]] || {
      echo "Cannot determine current image for $deployment." >&2
      rollback 1
    }

    # Ghi nhận trước khi set image để workload đang fail readiness cũng được rollback.
    # Workload mới tạo không có image cũ; rollback sẽ xóa nó thay vì ghi nhận sai.
    if ! is_created_ai_worker "$deployment"; then
      printf '%s\t%s\t%s\n' "$deployment" "$container" "$previous_image" \
        | sudo tee -a "$previous_file" >/dev/null
    fi
    APPLIED+=("$deployment")
    SERVICE_DEPLOYMENTS+=("$deployment")
  done < <(deployment_targets "$service")

  # Set image cho toàn bộ workload cùng service trước khi chờ rollout.
  # Với AI, image đã được pre-pull nên API và worker không tranh nhau tải image lớn.
  for deployment in "${SERVICE_DEPLOYMENTS[@]}"; do
    echo "Deploying $service workload $deployment..."
    if [[ "$deployment" == "bin-ecommerce-ai-service" ]]; then
      # Workflow đã thay tag trong manifest; apply env và image cùng một lần rollout.
      kubectl apply -f "$K3S_MANIFEST_PATH/apps/ai-service/deployment.yaml" >/dev/null
      AI_API_APPLIED=true
    else
      kubectl -n "$NAMESPACE" set image "deployment/$deployment" "$container=$image" >/dev/null
    fi
  done

  rollout_timeout="$(rollout_timeout_for "$service")"
  for deployment in "${SERVICE_DEPLOYMENTS[@]}"; do
    if ! kubectl -n "$NAMESPACE" rollout status \
      "deployment/$deployment" --timeout="$rollout_timeout"; then
      diagnose_rollout_failure "$deployment"
      # Nhánh if tự xử lý exit code nên phải gọi rollback trước khi kết thúc script.
      rollback 1
    fi
  done

  if [[ "$service" == "ai-service" ]]; then
    assert_ai_ranking_ready
  fi

  printf '%s\n' "$service" | sudo tee -a "$applied_file" >/dev/null
done

cleanup_prepull_pod

# Smoke test từ EC2 kiểm tra cả DNS/Ingress/public TLS mà người dùng thật sẽ
# gặp. Không gửi credential và không in response body có thể chứa token.
smoke_check() {
  local name="$1"
  local url="$2"
  local response_code=""

  echo "Smoke test: $name ($url)"
  if response_code="$(curl \
    --fail \
    --silent \
    --show-error \
    --connect-timeout 5 \
    --max-time "$SMOKE_MAX_TIME" \
    --retry "$SMOKE_RETRY_COUNT" \
    --retry-delay "$SMOKE_RETRY_DELAY" \
    --retry-max-time "$SMOKE_RETRY_MAX_TIME" \
    --retry-connrefused \
    --output /dev/null \
    --write-out '%{http_code}' \
    "$url")"; then
    echo "Smoke test passed: $name (HTTP ${response_code:-000})"
    return 0
  fi

  echo "Smoke test failed: $name ($url), last HTTP status: ${response_code:-000}" >&2
  return 1
}

smoke_check "API Gateway" \
  "https://api.binecommerce.site/api/v1/health"
smoke_check "Keycloak" \
  "https://keycloak.binecommerce.site/realms/bin-ecommerce/.well-known/openid-configuration"

# Frontend chay tren Vercel, doc lap voi rollout K3s; khong de loi edge tam thoi
# cua frontend lam backend production bi rollback oan.
if ! smoke_check "Frontend (warning only)" "https://www.binecommerce.site"; then
  echo "Warning: frontend smoke test failed; backend deployment remains successful." >&2
fi

# Đọc CronJob hiện tại trước khi áp dụng image release để rollback đủ spec và giữ tạm dừng vận hành.
# Kiểm tra entrypoint trong pod Seller mới đã ready. Lượt Forecast đầu tiên do Kubernetes tạo theo lịch.
# Bật lịch lần đầu, giữ suspend của CronJob đã được quản lý, rồi đọc lại image và trạng thái trên API server.
sync_seller_forecast_cronjob() {
  local image state suspend=false patch installed
  local -a previous=()
  image="$(image_variable seller-service)"
  kubectl -n "$NAMESPACE" exec deployment/bin-ecommerce-seller-service -- \
    node -e 'require("node:fs").accessSync("dist/services/seller-service/src/scripts/run-seller-daily-forecast.js")'

  state="$(kubectl -n "$NAMESPACE" get cronjob "$FORECAST_CRONJOB" --ignore-not-found \
    -o 'jsonpath={.spec}{"\n"}{.spec.suspend}{"\n"}{.metadata.annotations.forecast\.bin-ecommerce\.site/release-managed}')"
  mapfile -t previous <<< "$state"
  FORECAST_PREVIOUS_SPEC="${previous[0]:-}"
  FORECAST_PREVIOUS_MANAGED="${previous[2]:-}"
  if [[ "$FORECAST_PREVIOUS_MANAGED" == true && "${previous[1]:-}" == true ]]; then
    suspend=true
  fi

  printf -v patch '{"metadata":{"annotations":{"%s":"true"}},"spec":{"suspend":%s,"jobTemplate":{"spec":{"template":{"spec":{"containers":[{"name":"seller-forecast","image":"%s"}]}}}}}}' \
    "$FORECAST_RELEASE_ANNOTATION" "$suspend" "$image"
  # Render trước khi đánh dấu thay đổi để lỗi merge local không làm động tài nguyên đang chạy.
  local manifest
  manifest="$(kubectl -n "$NAMESPACE" patch --local -f "$FORECAST_CRON_MANIFEST" \
    --type=strategic -p "$patch" -o yaml)"
  FORECAST_CRON_TOUCHED=true
  kubectl -n "$NAMESPACE" apply -f - <<< "$manifest"

  installed="$(kubectl -n "$NAMESPACE" get cronjob "$FORECAST_CRONJOB" \
    -o 'jsonpath={.spec.jobTemplate.spec.template.spec.containers[?(@.name=="seller-forecast")].image}{" "}{.spec.suspend}')"
  if [[ "$installed" != "$image $suspend" ]]; then
    echo "Seller Forecast CronJob does not match this release." >&2
    return 1
  fi
  echo "Seller Forecast CronJob synced to $image (suspend=$suspend)."
}

if [[ " ${CHANGED[*]} " == *" seller-service "* ]]; then
  sync_seller_forecast_cronjob
fi

printf 'RELEASE_SHA=%s\nCHANGED_SERVICES=%s\n' "$RELEASE_SHA" "$CHANGED_SERVICES" \
  | sudo tee "$current_file" >/dev/null
echo "Production release $RELEASE_SHA deployed successfully."
