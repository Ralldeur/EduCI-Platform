import pg from "pg";

const { Pool } = pg;

export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgresql://educi_app:educi_app_pwd@postgres:5432/educi_db",
});

// Table préfixée `auth_` : educi_db est partagée avec chat-service.
// Keycloak a sa propre base (keycloak_db).
export async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_user_profiles (
      keycloak_user_id TEXT PRIMARY KEY,
      email             TEXT NOT NULL,
      grade_level       TEXT,
      bac_series        TEXT,
      created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}
