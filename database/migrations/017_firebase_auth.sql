-- Firebase Authentication (Google) as an identity provider only.
-- PostgreSQL remains the source of truth for users, roles and profiles.
-- No Firebase database / Firestore tables are created here.

ALTER TABLE users
    ADD COLUMN firebase_uid TEXT NULL,
    ADD COLUMN auth_provider VARCHAR(20) NOT NULL DEFAULT 'password';

ALTER TABLE users
    ADD CONSTRAINT users_auth_provider_check
    CHECK (auth_provider IN ('password', 'google'));

CREATE UNIQUE INDEX uq_users_firebase_uid
    ON users (firebase_uid)
    WHERE firebase_uid IS NOT NULL;
