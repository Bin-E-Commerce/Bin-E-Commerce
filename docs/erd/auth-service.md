# auth-service

## Tài khoản, phiên đăng nhập và hồ sơ

```mermaid
erDiagram
    direction TB

    users ||..o{ refresh_tokens : "có phiên"
    users ||..o{ user_addresses : "lưu địa chỉ"
    users ||..o{ user_refund_bank_accounts : "lưu tài khoản hoàn tiền"

    users {
        uuid id PK
        varchar email UK
        varchar keycloak_id UK
        varchar name
        varchar status
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        varchar token_hash
        varchar login_method
        timestamptz expires_at
        timestamptz revoked_at
    }

    user_addresses {
        uuid id PK
        uuid user_id FK "UK khi is_default = true"
        varchar label
        text street
        int ghn_province_id
        int ghn_district_id
        varchar ghn_ward_code
        boolean is_default
    }

    user_refund_bank_accounts {
        uuid id PK
        uuid user_id FK "UK khi is_default = true"
        varchar bank_code
        varchar account_holder
        varchar account_number
        boolean is_default
    }
```

- Đã đối chiếu [entity TypeORM](../../services/auth-service/src/database/entities), [SQL khởi tạo DB](../../infra/docker/postgres-init/01-create-databases.sql) và [migration](../../services/auth-service/src/database/migrations). FK của `refresh_tokens` và `user_addresses` được xác nhận từ metadata TypeORM. Schema PostgreSQL triển khai chưa được kiểm tra.
- Tham chiếu logic gồm `keycloak_id` và mã địa giới GHN. `order-service` lưu `shipping_address_id` và `refund_bank_account_id` để tham chiếu hai bảng hồ sơ tương ứng.

## Phân quyền

```mermaid
erDiagram
    direction TB

    users ||..o{ access_user_roles : "nhận vai trò"
    access_roles ||..o{ access_user_roles : "được gán"
    access_roles ||..o{ access_role_permissions : "được cấp quyền"
    access_permissions ||..o{ access_role_permissions : "được cấp"

    users {
        uuid id PK
        varchar email UK
        varchar keycloak_id UK
        varchar role
    }

    access_user_roles {
        uuid id PK
        uuid user_id FK
        uuid role_id FK "UK ghép (user_id, role_id)"
        boolean is_active
        timestamptz expires_at
    }

    access_roles {
        uuid id PK
        varchar code UK
        varchar name
        boolean is_active
    }

    access_role_permissions {
        uuid id PK
        uuid role_id FK
        uuid permission_id FK
        varchar scope "UK ghép (role_id, permission_id, scope)"
        boolean is_active
    }

    access_permissions {
        uuid id PK
        varchar code UK
        varchar resource
        varchar action
        boolean is_active
    }
```

- FK và UK ghép được xác nhận từ [metadata của entity TypeORM](../../services/auth-service/src/database/entities). Repo chưa có migration tạo các bảng phân quyền. Schema PostgreSQL triển khai chưa được kiểm tra.
- `users.keycloak_id` là tham chiếu logic đến định danh tài khoản trong Keycloak.
