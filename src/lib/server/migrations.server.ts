// Database schema for SEO Intelligence. Each migration runs once, in order,
// and is recorded in schema_migrations. Never edit a migration that has
// shipped: add a new one instead.
import type { Pool, RowDataPacket } from "mysql2/promise";

export const MIGRATIONS: Array<{ id: string; statements: string[] }> = [
  {
    id: "001_accounts",
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        google_sub VARCHAR(64) NOT NULL,
        email VARCHAR(320) NOT NULL,
        name VARCHAR(200) NULL,
        avatar_url VARCHAR(1024) NULL,
        plan VARCHAR(20) NOT NULL DEFAULT 'free',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        last_login_at DATETIME NULL,
        UNIQUE KEY users_google_sub (google_sub),
        KEY users_email (email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS sessions (
        id CHAR(64) NOT NULL PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME NOT NULL,
        last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        user_agent VARCHAR(255) NULL,
        KEY sessions_user (user_id),
        KEY sessions_expires (expires_at),
        CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS google_connections (
        user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        scope TEXT NOT NULL,
        access_token_enc TEXT NOT NULL,
        refresh_token_enc TEXT NULL,
        expires_at DATETIME NOT NULL,
        connected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT google_connections_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS sites (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        url VARCHAR(255) NOT NULL,
        label VARCHAR(120) NULL,
        gsc_property VARCHAR(255) NULL,
        brand_terms VARCHAR(500) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY sites_user_url (user_id, url),
        CONSTRAINT sites_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS usage_counters (
        user_id BIGINT UNSIGNED NOT NULL,
        metric VARCHAR(40) NOT NULL,
        period CHAR(7) NOT NULL,
        used INT UNSIGNED NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, metric, period),
        CONSTRAINT usage_counters_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS usage_fingerprints (
        metric VARCHAR(40) NOT NULL,
        period CHAR(7) NOT NULL,
        fingerprint CHAR(64) NOT NULL,
        used INT UNSIGNED NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (metric, period, fingerprint),
        KEY usage_fingerprints_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "002_reports",
    statements: [
      `CREATE TABLE IF NOT EXISTS reports (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        kind VARCHAR(40) NOT NULL,
        source VARCHAR(20) NOT NULL,
        settings JSON NOT NULL,
        data MEDIUMTEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY reports_site_kind (site_id, kind, created_at),
        CONSTRAINT reports_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT reports_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "003_geo_checks",
    statements: [
      `CREATE TABLE IF NOT EXISTS geo_checks (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        url VARCHAR(2048) NOT NULL,
        result MEDIUMTEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY geo_checks_user (user_id, created_at),
        CONSTRAINT geo_checks_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "004_billing",
    statements: [
      "ALTER TABLE users ADD COLUMN stripe_customer_id VARCHAR(64) NULL, ADD KEY users_stripe_customer (stripe_customer_id)",
      `CREATE TABLE IF NOT EXISTS subscriptions (
        user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        provider VARCHAR(20) NOT NULL,
        subscription_id VARCHAR(64) NOT NULL,
        customer_id VARCHAR(64) NULL,
        plan VARCHAR(20) NOT NULL,
        billing_interval VARCHAR(10) NOT NULL,
        status VARCHAR(30) NOT NULL,
        current_period_end DATETIME NULL,
        cancel_at_period_end TINYINT(1) NOT NULL DEFAULT 0,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY subscriptions_subscription (subscription_id),
        CONSTRAINT subscriptions_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS billing_events (
        id VARCHAR(80) NOT NULL PRIMARY KEY,
        type VARCHAR(80) NOT NULL,
        received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "005_scheduled_changes",
    statements: [
      "ALTER TABLE subscriptions ADD COLUMN scheduled_plan VARCHAR(20) NULL, ADD COLUMN scheduled_interval VARCHAR(10) NULL, ADD COLUMN scheduled_at DATETIME NULL",
    ],
  },
  {
    id: "006_ctr_tests",
    statements: [
      `CREATE TABLE IF NOT EXISTS ctr_tests (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        keyword VARCHAR(300) NOT NULL,
        page_url VARCHAR(2048) NOT NULL,
        old_title VARCHAR(500) NOT NULL,
        old_meta VARCHAR(1000) NOT NULL,
        new_title VARCHAR(500) NOT NULL,
        new_meta VARCHAR(1000) NOT NULL,
        attempt INT UNSIGNED NOT NULL DEFAULT 1,
        started_on DATE NOT NULL,
        measure_on DATE NOT NULL,
        baseline_clicks INT UNSIGNED NULL,
        baseline_impressions INT UNSIGNED NULL,
        baseline_ctr DOUBLE NULL,
        baseline_position DOUBLE NULL,
        after_clicks INT UNSIGNED NULL,
        after_impressions INT UNSIGNED NULL,
        after_ctr DOUBLE NULL,
        after_position DOUBLE NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'testing',
        serp_warning TINYINT(1) NOT NULL DEFAULT 0,
        measured_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY ctr_tests_user (user_id, created_at),
        KEY ctr_tests_due (status, measure_on),
        CONSTRAINT ctr_tests_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT ctr_tests_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "007_stripe_mode",
    statements: [
      // NULL means the row was made with test keys, before live mode existed.
      "ALTER TABLE subscriptions ADD COLUMN livemode TINYINT(1) NULL",
      "ALTER TABLE users ADD COLUMN stripe_customer_livemode TINYINT(1) NULL",
    ],
  },
  {
    id: "008_active_site",
    statements: ["ALTER TABLE users ADD COLUMN active_site_id BIGINT UNSIGNED NULL"],
  },
  {
    id: "009_citation_assessments",
    statements: [
      `CREATE TABLE IF NOT EXISTS citation_assessments (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        answers MEDIUMTEXT NULL,
        result MEDIUMTEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY citation_site (site_id, created_at),
        CONSTRAINT citation_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT citation_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "010_gap_tracker",
    statements: [
      `CREATE TABLE IF NOT EXISTS listening_log (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        logged_on DATE NOT NULL,
        platform VARCHAR(60) NOT NULL DEFAULT '',
        source VARCHAR(2048) NOT NULL DEFAULT '',
        topic VARCHAR(300) NOT NULL,
        type VARCHAR(20) NOT NULL,
        angle VARCHAR(500) NOT NULL DEFAULT '',
        volume TINYINT UNSIGNED NULL,
        pain TINYINT UNSIGNED NULL,
        coverage TINYINT UNSIGNED NULL,
        covered_by TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY listening_site (site_id, logged_on),
        CONSTRAINT listening_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT listening_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS calendar_items (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        log_id BIGINT UNSIGNED NULL,
        headline VARCHAR(300) NOT NULL,
        content_type VARCHAR(20) NOT NULL,
        source VARCHAR(40) NOT NULL,
        gap_type VARCHAR(20) NULL,
        gap_score TINYINT UNSIGNED NULL,
        focus_keyword VARCHAR(200) NOT NULL DEFAULT '',
        feeds_into VARCHAR(200) NOT NULL DEFAULT '',
        format VARCHAR(40) NOT NULL,
        priority VARCHAR(20) NOT NULL,
        sprint VARCHAR(40) NOT NULL DEFAULT '',
        publish_on DATE NULL,
        status VARCHAR(20) NOT NULL,
        angle VARCHAR(500) NOT NULL DEFAULT '',
        url VARCHAR(2048) NOT NULL DEFAULT '',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY calendar_site (site_id, publish_on),
        CONSTRAINT calendar_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT calendar_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE,
        CONSTRAINT calendar_log_fk FOREIGN KEY (log_id) REFERENCES listening_log (id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS site_inventory (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        pages MEDIUMTEXT NOT NULL,
        note VARCHAR(300) NOT NULL DEFAULT '',
        fetched_at DATETIME NOT NULL,
        CONSTRAINT inventory_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "011_site_audit",
    statements: [
      `CREATE TABLE IF NOT EXISTS site_crawls (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'queued',
        pages_done INT UNSIGNED NOT NULL DEFAULT 0,
        page_limit INT UNSIGNED NOT NULL,
        error VARCHAR(500) NULL,
        result MEDIUMTEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        started_at DATETIME NULL,
        finished_at DATETIME NULL,
        KEY site_crawls_site (site_id, created_at),
        KEY site_crawls_status (status),
        CONSTRAINT site_crawls_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT site_crawls_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS site_speed (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        data MEDIUMTEXT NOT NULL,
        note VARCHAR(300) NOT NULL DEFAULT '',
        checked_at DATETIME NOT NULL,
        CONSTRAINT site_speed_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "012_clusters",
    statements: [
      `CREATE TABLE IF NOT EXISTS clusters (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        name VARCHAR(120) NOT NULL,
        destination VARCHAR(2048) NOT NULL,
        result MEDIUMTEXT NULL,
        checked_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY clusters_site (site_id),
        CONSTRAINT clusters_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT clusters_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS cluster_posts (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        cluster_id BIGINT UNSIGNED NOT NULL,
        url VARCHAR(2048) NOT NULL,
        title VARCHAR(300) NOT NULL DEFAULT '',
        type VARCHAR(20) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY cluster_posts_cluster (cluster_id),
        CONSTRAINT cluster_posts_cluster_fk FOREIGN KEY (cluster_id) REFERENCES clusters (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "013_site_pages",
    statements: [
      `CREATE TABLE IF NOT EXISTS site_pages (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        data MEDIUMTEXT NOT NULL,
        crawled_at DATETIME NOT NULL,
        CONSTRAINT site_pages_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "014_not_offers",
    statements: [
      `CREATE TABLE IF NOT EXISTS cluster_not_offers (
        site_id BIGINT UNSIGNED NOT NULL,
        url VARCHAR(700) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (site_id, url),
        CONSTRAINT not_offers_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "015_competitor_matrix",
    statements: [
      `CREATE TABLE IF NOT EXISTS dfs_serp (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        keyword VARCHAR(120) NOT NULL,
        location INT UNSIGNED NOT NULL,
        device VARCHAR(10) NOT NULL,
        items MEDIUMTEXT NOT NULL,
        fetched_at DATETIME NOT NULL,
        KEY dfs_serp_lookup (keyword, location, device, fetched_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS dfs_volume (
        keyword VARCHAR(120) NOT NULL,
        location INT UNSIGNED NOT NULL,
        volume INT UNSIGNED NULL,
        cpc DOUBLE NULL,
        fetched_at DATETIME NOT NULL,
        PRIMARY KEY (keyword, location)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS dfs_tasks (
        task_id VARCHAR(64) NOT NULL PRIMARY KEY,
        kind VARCHAR(10) NOT NULL,
        tag VARCHAR(400) NOT NULL,
        user_id BIGINT UNSIGNED NULL,
        posted_at DATETIME NOT NULL,
        KEY dfs_tasks_kind (kind, posted_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS dfs_spend (
        day DATE NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        cost DOUBLE NOT NULL DEFAULT 0,
        PRIMARY KEY (day, user_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS matrix_settings (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        location INT UNSIGNED NOT NULL,
        device VARCHAR(10) NOT NULL,
        competitors TEXT NOT NULL,
        discovered TEXT NULL,
        discovered_at DATETIME NULL,
        CONSTRAINT matrix_settings_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS matrix_keywords (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        keyword VARCHAR(120) NOT NULL,
        intent VARCHAR(20) NOT NULL,
        last_manual DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY matrix_keyword_site (site_id, keyword),
        CONSTRAINT matrix_keywords_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE,
        CONSTRAINT matrix_keywords_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS matrix_snapshots (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        keyword_id BIGINT UNSIGNED NOT NULL,
        captured_on DATE NOT NULL,
        you SMALLINT UNSIGNED NULL,
        your_url VARCHAR(2048) NULL,
        competitors TEXT NOT NULL,
        gap VARCHAR(12) NOT NULL,
        UNIQUE KEY matrix_snapshot_day (keyword_id, captured_on),
        CONSTRAINT matrix_snapshots_keyword_fk FOREIGN KEY (keyword_id) REFERENCES matrix_keywords (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "016_matrix_ideas",
    statements: [
      "ALTER TABLE dfs_serp ADD COLUMN info VARCHAR(600) NULL",
      `CREATE TABLE IF NOT EXISTS matrix_ideas (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        data MEDIUMTEXT NOT NULL,
        fetched_at DATETIME NOT NULL,
        CONSTRAINT matrix_ideas_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "017_snapshot_depth",
    statements: ["ALTER TABLE matrix_snapshots ADD COLUMN checked SMALLINT UNSIGNED NULL"],
  },
  {
    id: "018_workspaces",
    statements: [
      "ALTER TABLE users ADD COLUMN active_workspace BIGINT UNSIGNED NULL",
      `CREATE TABLE IF NOT EXISTS workspace_members (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        owner_id BIGINT UNSIGNED NOT NULL,
        member_id BIGINT UNSIGNED NULL,
        email VARCHAR(255) NOT NULL,
        role VARCHAR(10) NOT NULL,
        site_ids TEXT NULL,
        active_site_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        accepted_at DATETIME NULL,
        UNIQUE KEY workspace_member_email (owner_id, email),
        KEY workspace_member_user (member_id),
        CONSTRAINT workspace_owner_fk FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT workspace_member_fk FOREIGN KEY (member_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "019_white_label",
    statements: [
      `CREATE TABLE IF NOT EXISTS white_label (
        user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        logo MEDIUMTEXT NULL,
        color VARCHAR(7) NOT NULL,
        contact VARCHAR(200) NOT NULL DEFAULT '',
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT white_label_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "020_pagespeed_quota",
    statements: [
      `CREATE TABLE IF NOT EXISTS api_daily_usage (
        api VARCHAR(20) NOT NULL,
        day CHAR(10) NOT NULL,
        used INT UNSIGNED NOT NULL DEFAULT 0,
        PRIMARY KEY (api, day)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      "ALTER TABLE site_speed ADD COLUMN pending_urls TEXT NULL",
    ],
  },
  {
    id: "021_gap_cpc",
    statements: [
      "ALTER TABLE sites ADD COLUMN cpc_location INT UNSIGNED NULL",
      `CREATE TABLE IF NOT EXISTS cpc_keywords (
        site_id BIGINT UNSIGNED NOT NULL,
        keyword VARCHAR(120) NOT NULL,
        location INT UNSIGNED NOT NULL,
        PRIMARY KEY (site_id, keyword),
        KEY cpc_keywords_lookup (keyword, location),
        CONSTRAINT cpc_keywords_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "022_volume_history",
    statements: [
      `CREATE TABLE IF NOT EXISTS dfs_volume_history (
        keyword VARCHAR(120) NOT NULL,
        location INT UNSIGNED NOT NULL,
        volume INT UNSIGNED NULL,
        cpc DOUBLE NULL,
        fetched_on DATE NOT NULL,
        PRIMARY KEY (keyword, location, fetched_on)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `INSERT IGNORE INTO dfs_volume_history (keyword, location, volume, cpc, fetched_on)
        SELECT keyword, location, volume, cpc, DATE(fetched_at) FROM dfs_volume`,
    ],
  },
  {
    id: "023_addon_packs",
    statements: [
      `ALTER TABLE subscriptions
        ADD COLUMN addon_sites INT UNSIGNED NOT NULL DEFAULT 0,
        ADD COLUMN addon_keywords INT UNSIGNED NOT NULL DEFAULT 0,
        ADD COLUMN scheduled_addon_sites INT UNSIGNED NULL,
        ADD COLUMN scheduled_addon_keywords INT UNSIGNED NULL`,
    ],
  },
  {
    id: "024_backups_alerts_emails",
    statements: [
      `CREATE TABLE IF NOT EXISTS db_backups (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        started_at DATETIME NOT NULL,
        finished_at DATETIME NULL,
        file VARCHAR(120) NULL,
        bytes BIGINT UNSIGNED NULL,
        tables_count INT UNSIGNED NULL,
        rows_count BIGINT UNSIGNED NULL,
        offsite TINYINT(1) NOT NULL DEFAULT 0,
        error VARCHAR(500) NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS ops_alerts (
        alert_key VARCHAR(120) NOT NULL PRIMARY KEY,
        last_sent_at DATETIME NOT NULL,
        count_since INT UNSIGNED NOT NULL DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS email_log (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        kind VARCHAR(40) NOT NULL,
        ref VARCHAR(120) NOT NULL DEFAULT '',
        sent_at DATETIME NOT NULL,
        UNIQUE KEY email_once (user_id, kind, ref)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      "ALTER TABLE users ADD COLUMN email_notifications TINYINT(1) NOT NULL DEFAULT 1",
    ],
  },
  {
    id: "025_ctr_verdict",
    statements: [
      `ALTER TABLE ctr_tests
        ADD COLUMN confidence VARCHAR(12) NULL,
        ADD COLUMN lift DOUBLE NULL,
        ADD COLUMN impressions_change DOUBLE NULL,
        ADD COLUMN control_keywords INT UNSIGNED NULL,
        ADD COLUMN control_ratio DOUBLE NULL`,
    ],
  },
  {
    id: "026_page_changes",
    statements: [
      `CREATE TABLE IF NOT EXISTS page_watch (
        site_id BIGINT UNSIGNED NOT NULL,
        url VARCHAR(700) NOT NULL,
        snapshot TEXT NOT NULL,
        checked_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, url),
        CONSTRAINT page_watch_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS page_changes (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        url VARCHAR(700) NOT NULL,
        field VARCHAR(20) NOT NULL,
        old_value VARCHAR(1000) NOT NULL,
        new_value VARCHAR(1000) NOT NULL,
        detected_on DATE NOT NULL,
        source VARCHAR(10) NOT NULL,
        in_ctr_log TINYINT(1) NOT NULL DEFAULT 0,
        before_clicks INT UNSIGNED NULL,
        before_impressions INT UNSIGNED NULL,
        before_position DOUBLE NULL,
        after_clicks INT UNSIGNED NULL,
        after_impressions INT UNSIGNED NULL,
        after_position DOUBLE NULL,
        measured_at DATETIME NULL,
        KEY page_changes_site (site_id, detected_on),
        KEY page_changes_due (measured_at, detected_on),
        CONSTRAINT page_changes_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      "ALTER TABLE sites ADD COLUMN watch_checked_at DATETIME NULL",
    ],
  },
  {
    id: "027_matrix_countries",
    statements: [
      `CREATE TABLE IF NOT EXISTS matrix_locations (
        site_id BIGINT UNSIGNED NOT NULL,
        location INT UNSIGNED NOT NULL,
        PRIMARY KEY (site_id, location),
        CONSTRAINT matrix_locations_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      "ALTER TABLE matrix_snapshots ADD COLUMN location INT UNSIGNED NOT NULL DEFAULT 0",
      // Snapshots so far were all in the site's main country.
      `UPDATE matrix_snapshots s JOIN matrix_keywords k ON k.id = s.keyword_id
         JOIN matrix_settings m ON m.site_id = k.site_id SET s.location = m.location`,
      `ALTER TABLE matrix_snapshots ADD UNIQUE KEY matrix_snapshot_country_day (keyword_id, location, captured_on),
         DROP INDEX matrix_snapshot_day`,
    ],
  },
  {
    id: "028_ga4",
    statements: [
      "ALTER TABLE sites ADD COLUMN ga4_property VARCHAR(40) NULL",
      "ALTER TABLE sites ADD COLUMN ga4_name VARCHAR(300) NULL",
      "ALTER TABLE sites ADD COLUMN ga4_checked_at DATETIME NULL",
      `CREATE TABLE IF NOT EXISTS ga4_reports (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        property VARCHAR(40) NOT NULL,
        end_on DATE NOT NULL,
        data JSON NOT NULL,
        fetched_at DATETIME NOT NULL,
        KEY ga4_reports_site (site_id, fetched_at),
        CONSTRAINT ga4_reports_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "029_mcp_connector",
    statements: [
      `CREATE TABLE IF NOT EXISTS mcp_clients (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        name VARCHAR(200) NOT NULL,
        redirect_uris JSON NOT NULL,
        created_at DATETIME NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS mcp_codes (
        code_hash CHAR(64) NOT NULL PRIMARY KEY,
        client_id VARCHAR(64) NOT NULL,
        person_id BIGINT UNSIGNED NOT NULL,
        owner_id BIGINT UNSIGNED NOT NULL,
        redirect_uri VARCHAR(2000) NOT NULL,
        code_challenge VARCHAR(128) NOT NULL,
        expires_at DATETIME NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS mcp_tokens (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        access_hash CHAR(64) NOT NULL,
        refresh_hash CHAR(64) NOT NULL,
        client_id VARCHAR(64) NOT NULL,
        person_id BIGINT UNSIGNED NOT NULL,
        owner_id BIGINT UNSIGNED NOT NULL,
        access_expires_at DATETIME NOT NULL,
        refresh_expires_at DATETIME NOT NULL,
        created_at DATETIME NOT NULL,
        last_used_at DATETIME NULL,
        UNIQUE KEY mcp_tokens_access (access_hash),
        UNIQUE KEY mcp_tokens_refresh (refresh_hash),
        KEY mcp_tokens_person (person_id),
        CONSTRAINT mcp_tokens_person_fk FOREIGN KEY (person_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "030_ctr_drafts",
    statements: [
      `CREATE TABLE IF NOT EXISTS ctr_drafts (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        keyword VARCHAR(300) NOT NULL,
        page_url VARCHAR(2048) NOT NULL,
        page_hash CHAR(64) NOT NULL,
        old_title VARCHAR(500) NOT NULL,
        old_meta VARCHAR(1000) NOT NULL,
        new_title VARCHAR(500) NOT NULL,
        new_meta VARCHAR(1000) NOT NULL,
        note VARCHAR(1000) NULL,
        source VARCHAR(40) NOT NULL,
        created_at DATETIME NOT NULL,
        UNIQUE KEY ctr_drafts_one (site_id, keyword(191), page_hash),
        CONSTRAINT ctr_drafts_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "031_ai_visibility",
    statements: [
      `CREATE TABLE IF NOT EXISTS geo_scans (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        result MEDIUMTEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY geo_scans_site (site_id, created_at),
        CONSTRAINT geo_scans_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS ai_impressions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        data MEDIUMTEXT NOT NULL,
        uploaded_at DATETIME NOT NULL,
        KEY ai_impressions_site (site_id, uploaded_at),
        CONSTRAINT ai_impressions_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS ai_mentions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        data MEDIUMTEXT NOT NULL,
        fetched_at DATETIME NOT NULL,
        KEY ai_mentions_site (site_id, fetched_at),
        CONSTRAINT ai_mentions_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "032_cpc_estimates",
    statements: [
      `CREATE TABLE IF NOT EXISTS cpc_estimates (
        site_id BIGINT UNSIGNED NOT NULL,
        location INT UNSIGNED NOT NULL,
        cpc DOUBLE NULL,
        sample INT UNSIGNED NOT NULL DEFAULT 0,
        examples TEXT NULL,
        fetched_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, location),
        CONSTRAINT cpc_estimates_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "033_gsc_trends",
    statements: [
      `CREATE TABLE IF NOT EXISTS gsc_trends (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        data MEDIUMTEXT NOT NULL,
        fetched_at DATETIME NOT NULL,
        CONSTRAINT gsc_trends_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "034_url_inspections",
    statements: [
      `CREATE TABLE IF NOT EXISTS url_inspections (
        site_id BIGINT UNSIGNED NOT NULL,
        url_hash CHAR(64) NOT NULL,
        url TEXT NOT NULL,
        verdict VARCHAR(20) NOT NULL,
        coverage VARCHAR(200) NOT NULL,
        robots VARCHAR(40) NULL,
        last_crawl DATETIME NULL,
        google_canonical TEXT NULL,
        user_canonical TEXT NULL,
        checked_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, url_hash),
        KEY url_inspections_checked (site_id, checked_at),
        CONSTRAINT url_inspections_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS inspection_runs (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        checked INT UNSIGNED NOT NULL DEFAULT 0,
        not_indexed INT UNSIGNED NOT NULL DEFAULT 0,
        previous_not_indexed INT UNSIGNED NULL,
        finished_at DATETIME NOT NULL,
        CONSTRAINT inspection_runs_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "035_serp_features",
    statements: ["ALTER TABLE dfs_serp ADD COLUMN features TEXT NULL"],
  },
  {
    id: "036_content_briefs",
    statements: [
      `CREATE TABLE IF NOT EXISTS content_briefs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        keyword VARCHAR(200) NOT NULL,
        location INT UNSIGNED NOT NULL,
        device VARCHAR(10) NOT NULL,
        status VARCHAR(10) NOT NULL,
        data MEDIUMTEXT NULL,
        error VARCHAR(300) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY content_briefs_keyword (site_id, keyword),
        KEY content_briefs_status (status),
        CONSTRAINT content_briefs_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    id: "037_ctr_quality",
    statements: [
      `ALTER TABLE ctr_tests
        ADD COLUMN quality TEXT NULL,
        ADD COLUMN quality_checked_at DATETIME NULL`,
    ],
  },
  {
    id: "038_site_goals",
    statements: [
      `CREATE TABLE IF NOT EXISTS site_goals (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        metric VARCHAR(12) NOT NULL,
        baseline INT UNSIGNED NOT NULL,
        target INT UNSIGNED NOT NULL,
        target_date DATE NOT NULL,
        set_on DATE NOT NULL,
        CONSTRAINT site_goals_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "039_google_updates",
    statements: [
      `CREATE TABLE IF NOT EXISTS google_updates (
        id VARCHAR(60) NOT NULL PRIMARY KEY,
        title VARCHAR(200) NOT NULL,
        kind VARCHAR(10) NOT NULL,
        begin_on DATE NOT NULL,
        end_on DATE NULL,
        fetched_at DATETIME NOT NULL,
        KEY google_updates_begin (begin_on)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS update_impacts (
        site_id BIGINT UNSIGNED NOT NULL,
        update_id VARCHAR(60) NOT NULL,
        data MEDIUMTEXT NOT NULL,
        final TINYINT(1) NOT NULL DEFAULT 0,
        computed_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, update_id),
        CONSTRAINT update_impacts_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "040_gsc_archive",
    statements: [
      `CREATE TABLE IF NOT EXISTS gsc_archive_state (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        property VARCHAR(300) NOT NULL,
        backfilled_at DATETIME NULL,
        daily_at DATETIME NULL,
        CONSTRAINT gsc_archive_state_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS gsc_daily (
        site_id BIGINT UNSIGNED NOT NULL,
        day DATE NOT NULL,
        clicks INT UNSIGNED NOT NULL,
        impressions INT UNSIGNED NOT NULL,
        ctr DOUBLE NOT NULL,
        position DOUBLE NOT NULL,
        PRIMARY KEY (site_id, day),
        CONSTRAINT gsc_daily_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS gsc_daily_split (
        site_id BIGINT UNSIGNED NOT NULL,
        day DATE NOT NULL,
        dim VARCHAR(8) NOT NULL,
        item VARCHAR(40) NOT NULL,
        clicks INT UNSIGNED NOT NULL,
        impressions INT UNSIGNED NOT NULL,
        position DOUBLE NOT NULL,
        PRIMARY KEY (site_id, day, dim, item),
        CONSTRAINT gsc_daily_split_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS gsc_weekly_rows (
        site_id BIGINT UNSIGNED NOT NULL,
        week DATE NOT NULL,
        dim VARCHAR(6) NOT NULL,
        item_hash CHAR(40) NOT NULL,
        item VARCHAR(2048) NOT NULL,
        clicks INT UNSIGNED NOT NULL,
        impressions INT UNSIGNED NOT NULL,
        position DOUBLE NOT NULL,
        PRIMARY KEY (site_id, week, dim, item_hash),
        CONSTRAINT gsc_weekly_rows_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "041_site_notes",
    statements: [
      `CREATE TABLE IF NOT EXISTS site_notes (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        noted_on DATE NOT NULL,
        text VARCHAR(200) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY site_notes_site (site_id, noted_on),
        CONSTRAINT site_notes_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "042_actions_done",
    statements: [
      `CREATE TABLE IF NOT EXISTS actions_done (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        action_key VARCHAR(300) NOT NULL,
        kind VARCHAR(12) NOT NULL,
        title VARCHAR(300) NOT NULL,
        page VARCHAR(2048) NULL,
        keyword VARCHAR(300) NULL,
        done_on DATE NOT NULL,
        check_on DATE NOT NULL,
        before_data TEXT NULL,
        result TEXT NULL,
        UNIQUE KEY actions_done_key (site_id, action_key(191)),
        KEY actions_done_check (check_on),
        CONSTRAINT actions_done_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    id: "043_calendar_cluster",
    statements: ["ALTER TABLE calendar_items ADD COLUMN cluster_id BIGINT UNSIGNED NULL"],
  },
  {
    // Search Console and Analytics can come from different Google accounts than the sign in,
    // and from each other: each keeps its own tokens and the Google email that granted them.
    id: "044_google_accounts",
    statements: [
      "ALTER TABLE google_connections ADD COLUMN google_email VARCHAR(320) NULL",
      `CREATE TABLE IF NOT EXISTS google_analytics_connections (
        user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        scope TEXT NOT NULL,
        access_token_enc TEXT NOT NULL,
        refresh_token_enc TEXT NULL,
        expires_at DATETIME NOT NULL,
        google_email VARCHAR(320) NULL,
        connected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT google_analytics_connections_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Shared reports: a frozen copy behind a private link, with views counted.
    id: "045_report_shares",
    statements: [
      `CREATE TABLE IF NOT EXISTS report_shares (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        token CHAR(32) NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        span TINYINT UNSIGNED NOT NULL,
        month CHAR(7) NOT NULL,
        data MEDIUMTEXT NOT NULL,
        views INT UNSIGNED NOT NULL DEFAULT 0,
        last_viewed_at DATETIME NULL,
        emailed INT UNSIGNED NOT NULL DEFAULT 0,
        revoked_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY report_shares_token (token),
        KEY report_shares_site (site_id, created_at),
        CONSTRAINT report_shares_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE,
        CONSTRAINT report_shares_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // When Google access ends, so the stored Google data can be deleted 30 days later
    // (privacy policy promise), unless the person connects again first.
    id: "046_google_disconnected",
    statements: [
      "ALTER TABLE users ADD COLUMN gsc_disconnected_at DATETIME NULL",
      "ALTER TABLE users ADD COLUMN ga_disconnected_at DATETIME NULL",
    ],
  },
  {
    // AI answer tracking: the questions a site tracks, each week's answer per
    // platform, the monthly known check, and the paid data tasks waiting.
    id: "047_ai_answers",
    statements: [
      `CREATE TABLE IF NOT EXISTS ai_questions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        question VARCHAR(500) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY ai_questions_unique (site_id, question(190)),
        CONSTRAINT ai_questions_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS ai_answers (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        question_id BIGINT UNSIGNED NOT NULL,
        platform VARCHAR(12) NOT NULL,
        week DATE NOT NULL,
        cited TINYINT(1) NOT NULL DEFAULT 0,
        cite_rank SMALLINT NULL,
        named TINYINT(1) NOT NULL DEFAULT 0,
        answer MEDIUMTEXT NOT NULL,
        sources TEXT NOT NULL,
        fanout TEXT NOT NULL,
        fetched_at DATETIME NOT NULL,
        UNIQUE KEY ai_answers_unique (question_id, platform, week),
        KEY ai_answers_site (site_id, week),
        CONSTRAINT ai_answers_question_fk FOREIGN KEY (question_id) REFERENCES ai_questions (id) ON DELETE CASCADE,
        CONSTRAINT ai_answers_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS ai_known (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        model VARCHAR(12) NOT NULL,
        model_name VARCHAR(80) NOT NULL DEFAULT '',
        month CHAR(7) NOT NULL,
        question VARCHAR(500) NOT NULL,
        knows TINYINT(1) NOT NULL DEFAULT 0,
        answer MEDIUMTEXT NOT NULL,
        fetched_at DATETIME NOT NULL,
        UNIQUE KEY ai_known_unique (site_id, model, month, question(150)),
        CONSTRAINT ai_known_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS ai_tasks (
        task_id VARCHAR(64) NOT NULL PRIMARY KEY,
        kind VARCHAR(12) NOT NULL,
        site_id BIGINT UNSIGNED NOT NULL,
        question_id BIGINT UNSIGNED NULL,
        period VARCHAR(10) NOT NULL,
        question VARCHAR(500) NOT NULL DEFAULT '',
        model_name VARCHAR(80) NOT NULL DEFAULT '',
        posted_at DATETIME NOT NULL,
        KEY ai_tasks_kind (kind, posted_at),
        KEY ai_tasks_site (site_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Backlinks: the latest result of each part per site (profile, weekly new and
    // lost, new and lost lists, linked pages with broken ones, competitor gap).
    id: "048_backlinks",
    statements: [
      `CREATE TABLE IF NOT EXISTS backlink_data (
        site_id BIGINT UNSIGNED NOT NULL,
        kind VARCHAR(12) NOT NULL,
        data MEDIUMTEXT NOT NULL,
        fetched_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, kind),
        CONSTRAINT backlink_data_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Social listening: per site settings (topics, review profiles), web mentions and
    // forum questions found each week, the monthly tone overview, reviews and their
    // totals, review tasks waiting in the standard queue, and which runs are done.
    id: "049_social_listening",
    statements: [
      `CREATE TABLE IF NOT EXISTS listening_settings (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        topics TEXT NOT NULL,
        profiles TEXT NOT NULL,
        updated_at DATETIME NOT NULL,
        CONSTRAINT listening_settings_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS listening_mentions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        kind VARCHAR(12) NOT NULL,
        subject VARCHAR(200) NOT NULL,
        url VARCHAR(1000) NOT NULL,
        domain VARCHAR(200) NOT NULL,
        title VARCHAR(300) NOT NULL,
        snippet VARCHAR(500) NOT NULL,
        page_type VARCHAR(40) NOT NULL,
        tone VARCHAR(10) NULL,
        emotions VARCHAR(100) NOT NULL DEFAULT '',
        published DATE NULL,
        found_on DATE NOT NULL,
        log_id BIGINT UNSIGNED NULL,
        UNIQUE KEY listening_mentions_unique (site_id, url(190)),
        KEY listening_mentions_found (site_id, found_on),
        CONSTRAINT listening_mentions_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS listening_tone (
        site_id BIGINT UNSIGNED NOT NULL,
        subject VARCHAR(150) NOT NULL,
        month CHAR(7) NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (site_id, subject, month),
        CONSTRAINT listening_tone_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS listening_review_totals (
        site_id BIGINT UNSIGNED NOT NULL,
        subject VARCHAR(150) NOT NULL,
        source VARCHAR(12) NOT NULL,
        title VARCHAR(200) NOT NULL DEFAULT '',
        rating DOUBLE NULL,
        reviews INT NULL,
        fetched_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, subject, source),
        CONSTRAINT listening_review_totals_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS listening_reviews (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        subject VARCHAR(200) NOT NULL,
        source VARCHAR(12) NOT NULL,
        review_id VARCHAR(120) NOT NULL,
        rating DOUBLE NULL,
        text TEXT NOT NULL,
        answered TINYINT(1) NOT NULL DEFAULT 0,
        published DATE NULL,
        author VARCHAR(120) NOT NULL DEFAULT '',
        log_id BIGINT UNSIGNED NULL,
        fetched_at DATETIME NOT NULL,
        UNIQUE KEY listening_reviews_unique (site_id, source, subject(80), review_id(100)),
        CONSTRAINT listening_reviews_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS listening_tasks (
        task_id VARCHAR(64) NOT NULL PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        source VARCHAR(12) NOT NULL,
        subject VARCHAR(200) NOT NULL,
        posted_at DATETIME NOT NULL,
        KEY listening_tasks_source (source, posted_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS listening_runs (
        site_id BIGINT UNSIGNED NOT NULL,
        kind VARCHAR(12) NOT NULL,
        period VARCHAR(10) NOT NULL,
        ran_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, kind, period),
        CONSTRAINT listening_runs_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Plan revision (5 December 2026): add-on packs keep the size they were bought
    // at, and social listening is switched on per site (Pro 1, Agency 5).
    id: "050_plan_revision",
    statements: [
      "ALTER TABLE subscriptions ADD COLUMN addon_sites_extra INT NULL",
      "ALTER TABLE subscriptions ADD COLUMN addon_keywords_extra INT NULL",
      "ALTER TABLE listening_settings ADD COLUMN enabled TINYINT(1) NOT NULL DEFAULT 1",
    ],
  },
  {
    // AI credits (5 December 2026): each account's monthly allowance used and
    // top-up balance, every credit movement, and the service's AI spend per day.
    id: "051_ai_credits",
    statements: [
      `CREATE TABLE IF NOT EXISTS ai_credit_state (
        user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        month CHAR(7) NOT NULL,
        allowance_used INT NOT NULL DEFAULT 0,
        topup INT NOT NULL DEFAULT 0,
        CONSTRAINT ai_credit_state_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS ai_credit_ledger (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NULL,
        kind VARCHAR(12) NOT NULL,
        feature VARCHAR(40) NOT NULL DEFAULT '',
        credits INT NOT NULL,
        cost_usd DECIMAL(10,6) NOT NULL DEFAULT 0,
        tokens_in INT NOT NULL DEFAULT 0,
        tokens_out INT NOT NULL DEFAULT 0,
        invoice_item VARCHAR(64) NULL,
        paid TINYINT(1) NULL,
        created_at DATETIME NOT NULL,
        KEY ai_credit_ledger_user (user_id, created_at),
        KEY ai_credit_ledger_item (invoice_item),
        CONSTRAINT ai_credit_ledger_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS claude_spend (
        day DATE NOT NULL PRIMARY KEY,
        cost DECIMAL(10,6) NOT NULL DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // The "What this means for you" explanation saved per site and tab, with a
    // hash of the data it was written from, so it is rewritten only when that changes.
    id: "052_ai_insights",
    statements: [
      `CREATE TABLE IF NOT EXISTS ai_insights (
        site_id BIGINT UNSIGNED NOT NULL,
        tab VARCHAR(20) NOT NULL,
        data_hash CHAR(64) NOT NULL,
        text TEXT NOT NULL,
        written_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, tab),
        CONSTRAINT ai_insights_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Refunds and chargebacks on AI credit top-ups: how many of a top-up's
    // credits have been taken back, and a block on buying more while a
    // dispute is open or after one is lost.
    id: "053_topup_clawback",
    statements: [
      "ALTER TABLE ai_credit_ledger ADD COLUMN clawed INT NOT NULL DEFAULT 0",
      "ALTER TABLE ai_credit_state ADD COLUMN topup_blocked VARCHAR(16) NULL",
    ],
  },
  {
    // Saved AI reads and write-ups, per site: cannibalisation Watch reads,
    // listening themes, pain points, report summaries (built in), and brief
    // write-ups, why cited and review replies (paid for with credits, so kept).
    id: "054_ai_reads",
    statements: [
      `CREATE TABLE IF NOT EXISTS ai_reads (
        site_id BIGINT UNSIGNED NOT NULL,
        kind VARCHAR(20) NOT NULL,
        subject VARCHAR(190) NOT NULL,
        data_hash CHAR(64) NOT NULL,
        text MEDIUMTEXT NOT NULL,
        written_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, kind, subject),
        CONSTRAINT ai_reads_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Paid data safety (Ndumiso, 7 December 2026): budget held before a paid
    // call is posted, spend recorded by feature, and a service wide pause
    // after a run of provider failures.
    id: "055_dfs_safety",
    statements: [
      `CREATE TABLE IF NOT EXISTS dfs_holds (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        feature VARCHAR(20) NOT NULL,
        amount DOUBLE NOT NULL,
        created_at DATETIME NOT NULL,
        KEY dfs_holds_open (created_at),
        KEY dfs_holds_user (user_id, feature, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS dfs_spend_feature (
        day DATE NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        feature VARCHAR(20) NOT NULL,
        cost DOUBLE NOT NULL DEFAULT 0,
        PRIMARY KEY (day, user_id, feature)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS dfs_health (
        id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
        failures INT NOT NULL DEFAULT 0,
        paused_until DATETIME NULL,
        last_error VARCHAR(300) NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // The owner's admin: a record of what was done there (Ndumiso, 7 December 2026).
    id: "056_admin_log",
    statements: [
      `CREATE TABLE IF NOT EXISTS admin_log (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        admin_email VARCHAR(320) NOT NULL,
        action VARCHAR(40) NOT NULL,
        detail VARCHAR(500) NOT NULL,
        created_at DATETIME NOT NULL,
        KEY admin_log_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Pages a user marked as not meant for search, left out of every audit of the
    // site (Ndumiso, 8 December 2026).
    id: "057_audit_skips",
    statements: [
      `CREATE TABLE IF NOT EXISTS audit_skips (
        site_id BIGINT UNSIGNED NOT NULL,
        pattern VARCHAR(200) NOT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, pattern)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // When a site's Search Console property last had nothing to measure, so the
    // weekly update checks it daily instead of hourly and sends no alert.
    id: "058_gsc_empty_at",
    statements: ["ALTER TABLE sites ADD COLUMN gsc_empty_at DATETIME NULL"],
  },
  {
    // Bigger crawls (8 December 2026): a heartbeat so a long crawl that is still
    // working is never mistaken for one cut off by a restart, and room for the
    // larger audit result.
    id: "059_crawl_heartbeat",
    statements: [
      "ALTER TABLE site_crawls ADD COLUMN heartbeat_at DATETIME NULL",
      "ALTER TABLE site_crawls MODIFY result LONGTEXT NULL",
    ],
  },
  {
    // Content groups the owner defines by address pattern (8 December 2026).
    id: "060_content_groups",
    statements: [
      `CREATE TABLE IF NOT EXISTS content_groups (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        name VARCHAR(60) NOT NULL,
        patterns TEXT NOT NULL,
        created_at DATETIME NOT NULL,
        KEY content_groups_site (site_id),
        CONSTRAINT content_groups_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Bing Webmaster Tools (8 December 2026): the owner's connection, the Bing
    // site matched to each ForgeXD site, and Bing's daily and weekly data, kept
    // apart from Google's so the two engines are never mixed.
    id: "061_bing",
    statements: [
      `CREATE TABLE IF NOT EXISTS bing_connections (
        user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        access_token_enc TEXT NOT NULL,
        refresh_token_enc TEXT NULL,
        expires_at DATETIME NOT NULL,
        error VARCHAR(300) NULL,
        created_at DATETIME NOT NULL,
        CONSTRAINT bing_connections_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      "ALTER TABLE sites ADD COLUMN bing_site VARCHAR(300) NULL, ADD COLUMN bing_synced_at DATETIME NULL",
      `CREATE TABLE IF NOT EXISTS bing_daily (
        site_id BIGINT UNSIGNED NOT NULL,
        day DATE NOT NULL,
        clicks INT UNSIGNED NOT NULL,
        impressions INT UNSIGNED NOT NULL,
        PRIMARY KEY (site_id, day),
        CONSTRAINT bing_daily_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS bing_weekly_rows (
        site_id BIGINT UNSIGNED NOT NULL,
        week DATE NOT NULL,
        dim VARCHAR(6) NOT NULL,
        item_hash CHAR(40) NOT NULL,
        item VARCHAR(2048) NOT NULL,
        clicks INT UNSIGNED NOT NULL,
        impressions INT UNSIGNED NOT NULL,
        position DOUBLE NOT NULL,
        PRIMARY KEY (site_id, week, dim, item_hash),
        CONSTRAINT bing_weekly_rows_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Bing page submission (9 December 2026): which permission the owner gave,
    // and the pages ForgeXD submitted to Bing, so none is sent twice.
    id: "062_bing_submit",
    statements: [
      "ALTER TABLE bing_connections ADD COLUMN can_submit TINYINT(1) NOT NULL DEFAULT 0",
      `CREATE TABLE IF NOT EXISTS bing_submissions (
        site_id BIGINT UNSIGNED NOT NULL,
        url_hash CHAR(40) NOT NULL,
        url VARCHAR(2048) NOT NULL,
        submitted_at DATETIME NOT NULL,
        PRIMARY KEY (site_id, url_hash),
        CONSTRAINT bing_submissions_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Bing's crawl (9 December 2026): its latest daily crawl figures and the
    // addresses Bing's crawler had trouble with, for Site health.
    id: "063_bing_crawl",
    statements: [
      `CREATE TABLE IF NOT EXISTS bing_crawl (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        stats TEXT NULL,
        issues MEDIUMTEXT NULL,
        fetched_at DATETIME NOT NULL,
        CONSTRAINT bing_crawl_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Work with ForgeXD (9 December 2026): applications for a Growth Roadmap or
    // partnership, with what the tool knew about the site when they applied.
    id: "064_partner_applications",
    statements: [
      `CREATE TABLE IF NOT EXISTS partner_applications (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        site_id BIGINT UNSIGNED NULL,
        data TEXT NOT NULL,
        created_at DATETIME NOT NULL,
        KEY partner_applications_user (user_id, created_at),
        CONSTRAINT partner_applications_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Sales by channel (9 December 2026): what the owner spends on SEO a month
    // and what one lead is worth, both optional, so leads can be shown in money.
    id: "065_sales_values",
    statements: [
      "ALTER TABLE sites ADD COLUMN seo_spend_usd DECIMAL(10,2) NULL, ADD COLUMN lead_value_usd DECIMAL(10,2) NULL",
    ],
  },
  {
    // Site Health trend lines (9 December 2026): each finished audit's score,
    // worked out once and kept, so the trend never re-reads whole audit results.
    id: "066_crawl_health_score",
    statements: ["ALTER TABLE site_crawls ADD COLUMN health_score DECIMAL(5,1) NULL"],
  },
  {
    // Page checks (9 December 2026): one page checked for one search, starting
    // with the free on-page audit a visitor ran before signing up.
    id: "067_page_checks",
    statements: [
      `CREATE TABLE IF NOT EXISTS page_checks (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        site_id BIGINT UNSIGNED NOT NULL,
        url VARCHAR(2048) NOT NULL,
        keyphrase VARCHAR(300) NOT NULL,
        score TINYINT UNSIGNED NOT NULL,
        band VARCHAR(60) NOT NULL,
        fixes TEXT NOT NULL,
        source VARCHAR(20) NOT NULL,
        checked_at DATETIME NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY page_checks_site (site_id, checked_at)
      )`,
    ],
  },
  {
    // Email me this report (11 December 2026): a saved free on-page audit behind
    // a private link that was emailed to the visitor. Only the link's hash is
    // kept, and the email and network address only as salted hashes, cleared
    // after 30 days. Reports are deleted after 12 months.
    id: "068_free_audit_reports",
    statements: [
      `CREATE TABLE IF NOT EXISTS free_audit_reports (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        token_hash CHAR(64) NOT NULL,
        email_hash CHAR(64) NULL,
        ip_hash CHAR(64) NULL,
        data MEDIUMTEXT NOT NULL,
        views INT UNSIGNED NOT NULL DEFAULT 0,
        last_viewed_at DATETIME NULL,
        created_at DATETIME NOT NULL,
        UNIQUE KEY free_audit_reports_token (token_hash),
        KEY free_audit_reports_created (created_at),
        KEY free_audit_reports_email (email_hash, created_at),
        KEY free_audit_reports_ip (ip_hash, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Usage counts from the SEO Audit phone app (14 December 2026). Anonymous:
    // a random install id and session id made by the app, no IP address.
    // `day` and `hour` are South African time, for the admin's charts.
    id: "069_app_events",
    statements: [
      `CREATE TABLE IF NOT EXISTS app_events (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        created_at DATETIME NOT NULL,
        day DATE NOT NULL,
        hour TINYINT UNSIGNED NOT NULL,
        install_id CHAR(32) NOT NULL,
        session_id CHAR(32) NOT NULL,
        name VARCHAR(32) NOT NULL,
        source VARCHAR(16) NULL,
        content_type VARCHAR(16) NULL,
        band VARCHAR(16) NULL,
        score TINYINT UNSIGNED NULL,
        file_type VARCHAR(12) NULL,
        page VARCHAR(120) NULL,
        origin VARCHAR(24) NULL,
        platform VARCHAR(12) NOT NULL,
        os_version VARCHAR(16) NULL,
        app_version VARCHAR(16) NULL,
        tz VARCHAR(64) NULL,
        lang VARCHAR(16) NULL,
        KEY app_events_created (created_at),
        KEY app_events_day_name (day, name),
        KEY app_events_install (install_id, day)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Hourly jobs set aside sites or rows that keep failing, so they cannot take
    // every slot from other accounts (see job-backoff.server.ts).
    id: "070_job_backoff",
    statements: [
      `CREATE TABLE IF NOT EXISTS job_backoff (
        job VARCHAR(20) NOT NULL,
        item_id BIGINT UNSIGNED NOT NULL,
        until DATETIME NOT NULL,
        PRIMARY KEY (job, item_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Crawls used per account and site address this month. Unlike site_crawls it
    // is not deleted with the site, so removing and adding a site again does not
    // give a new month of crawls.
    id: "071_crawl_usage",
    statements: [
      `CREATE TABLE IF NOT EXISTS crawl_usage (
        crawl_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        url VARCHAR(255) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY crawl_usage_user_url (user_id, url, created_at),
        CONSTRAINT crawl_usage_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      // This month's crawls so far, so the change does not hand out a fresh allowance.
      `INSERT IGNORE INTO crawl_usage (crawl_id, user_id, url, created_at)
       SELECT c.id, c.user_id, LEFT(s.url, 255), c.created_at FROM site_crawls c
         JOIN sites s ON s.id = c.site_id
        WHERE c.created_at >= DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01')`,
    ],
  },
  {
    // Disconnecting is not deleting: shared links pause instead, and a reminder
    // goes out before a lapsed connection's history is deleted. Clocks started by
    // a Disconnect click before this change cannot be told apart from lapses, so
    // they are stopped: nothing is deleted without the new warning emails.
    id: "072_disconnect_not_delete",
    statements: [
      "ALTER TABLE report_shares ADD COLUMN paused_at DATETIME NULL",
      "ALTER TABLE users ADD COLUMN gsc_reminded_at DATETIME NULL",
      "UPDATE users SET gsc_disconnected_at = NULL WHERE gsc_disconnected_at IS NOT NULL",
    ],
  },
  {
    // ForgeXD SEO Audit app diagnostics (16 December 2026): how long a page took
    // to load and to check, why an audit failed, and crash and error reports
    // (app-crashes.ts), kept 90 days. No IP address or page address is stored.
    id: "073_app_diagnostics",
    statements: [
      `ALTER TABLE app_events ADD COLUMN fetch_ms INT UNSIGNED NULL,
        ADD COLUMN audit_ms INT UNSIGNED NULL, ADD COLUMN reason VARCHAR(16) NULL`,
      `CREATE TABLE IF NOT EXISTS app_crashes (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        report_id CHAR(32) NOT NULL,
        created_at DATETIME NOT NULL,
        day DATE NOT NULL,
        install_id CHAR(32) NOT NULL,
        session_id CHAR(32) NOT NULL,
        kind VARCHAR(8) NOT NULL,
        screen VARCHAR(32) NULL,
        error_name VARCHAR(64) NOT NULL,
        message VARCHAR(300) NOT NULL,
        stack TEXT NOT NULL,
        fingerprint CHAR(16) NOT NULL,
        platform VARCHAR(12) NOT NULL,
        os_version VARCHAR(16) NULL,
        app_version VARCHAR(16) NULL,
        UNIQUE KEY app_crashes_report (report_id),
        KEY app_crashes_created (created_at),
        KEY app_crashes_day_fingerprint (day, fingerprint)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // How each account uses SEO Intelligence, for the owner's admin (17 December
    // 2026). user_id is the person signed in, account_id the account they worked
    // in. Kept 13 months. No IP address, no full browser string.
    id: "074_user_activity",
    statements: [
      `CREATE TABLE IF NOT EXISTS user_activity (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        account_id BIGINT UNSIGNED NOT NULL,
        at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        kind VARCHAR(10) NOT NULL,
        name VARCHAR(40) NOT NULL,
        detail VARCHAR(120) NULL,
        device VARCHAR(10) NULL,
        browser VARCHAR(40) NULL,
        os VARCHAR(20) NULL,
        tz VARCHAR(50) NULL,
        lang VARCHAR(3) NULL,
        KEY user_activity_user (user_id, at),
        KEY user_activity_account (account_id, at),
        KEY user_activity_at (at, kind),
        CONSTRAINT user_activity_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT user_activity_account_fk FOREIGN KEY (account_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // Sign in history for the admin (18 December 2026): when, from which IP
    // address and browser. Kept 12 months, for security and support. And the
    // owner's choice to let ForgeXD see their Search Console numbers, which
    // Google's rules require before anyone at ForgeXD may look at them.
    id: "075_sign_ins_support_access",
    statements: [
      `CREATE TABLE IF NOT EXISTS sign_ins (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        ip VARCHAR(45) NULL,
        user_agent VARCHAR(512) NULL,
        device VARCHAR(10) NULL,
        browser VARCHAR(40) NULL,
        os VARCHAR(20) NULL,
        KEY sign_ins_user (user_id, at),
        KEY sign_ins_at (at),
        CONSTRAINT sign_ins_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      "ALTER TABLE users ADD COLUMN support_access_at DATETIME NULL",
    ],
  },
  {
    // Feedback and suggestions from SEO Intelligence and the free on page audit
    // (18 December 2026), read on the admin's Feedback tab. Kept two years. No IP
    // address. user_id is the signed in person who sent it, if anyone; closing
    // the account removes the link but keeps the anonymous message.
    id: "076_feedback",
    statements: [
      `CREATE TABLE IF NOT EXISTS feedback (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        created_at DATETIME NOT NULL,
        kind VARCHAR(12) NOT NULL,
        tool VARCHAR(24) NOT NULL,
        area VARCHAR(40) NULL,
        page VARCHAR(120) NULL,
        message TEXT NOT NULL,
        email VARCHAR(320) NULL,
        user_id BIGINT UNSIGNED NULL,
        status VARCHAR(8) NOT NULL DEFAULT 'new',
        KEY feedback_created (created_at),
        KEY feedback_status (status, created_at),
        CONSTRAINT feedback_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    // Where an emailed free audit report was asked for: 'web' or 'app' (21
    // December 2026), so the admin's SEO Audit app tab can count app reports
    // and their opens. Older reports stay NULL.
    id: "077_free_audit_report_source",
    statements: [
      `ALTER TABLE free_audit_reports ADD COLUMN source VARCHAR(8) NULL,
        ADD KEY free_audit_reports_source (source, created_at)`,
    ],
  },
  {
    // AI visibility gap (24 December 2026): the page level read of Search
    // Console's generative AI data, kept a day per site. Deleted with the site
    // and with the rest of the Search Console data.
    id: "078_ai_gap_pages",
    statements: [
      `CREATE TABLE IF NOT EXISTS ai_gap_pages (
        site_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        data MEDIUMTEXT NOT NULL,
        fetched_at DATETIME NOT NULL,
        CONSTRAINT ai_gap_pages_site_fk FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    // What each Visibility Gap lens expected when a CTR test started (24 December
    // 2026), for the admin's method check against what the rewrite gained.
    id: "079_ctr_test_lens",
    statements: [
      "ALTER TABLE ctr_tests ADD COLUMN market_ctr DOUBLE NULL, ADD COLUMN site_ctr DOUBLE NULL",
    ],
  },
  {
    // The data account's balance, for the owner's low balance email (25 December 2026).
    id: "080_data_balance",
    statements: [
      `ALTER TABLE dfs_health ADD COLUMN balance DOUBLE NULL, ADD COLUMN balance_at DATETIME NULL,
        ADD COLUMN balance_level VARCHAR(5) NULL, ADD COLUMN balance_emailed_at DATETIME NULL`,
    ],
  },
  {
    // The January 2027 core update was only announced on 16 December 2026, and
    // was measured and emailed as if it had started. Its results go, and its
    // emails stay on record under another name so the real ones can be sent.
    // The old fetch time makes the next hourly job read the feed again.
    id: "081_announced_updates",
    statements: [
      "DELETE FROM update_impacts WHERE update_id = 'fU879N8NogSGvAqh2dqp'",
      "DELETE FROM google_updates WHERE id = 'fU879N8NogSGvAqh2dqp'",
      `UPDATE email_log SET ref = CONCAT('announced:', ref)
        WHERE kind = 'google_update' AND ref LIKE '%:fU879N8NogSGvAqh2dqp%'`,
      "UPDATE google_updates SET fetched_at = '2000-01-01 00:00:00'",
    ],
  },
];

export async function runMigrations(pool: Pool): Promise<void> {
  const connection = await pool.getConnection();
  try {
    // One process at a time, so two app instances never migrate together.
    await connection.query("SELECT GET_LOCK('forgexd_migrations', 30)");
    await connection.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );
    const [done] = await connection.query<RowDataPacket[]>("SELECT id FROM schema_migrations");
    const applied = new Set(done.map((row) => String(row["id"])));
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.id)) continue;
      for (const statement of migration.statements) await connection.query(statement);
      await connection.query("INSERT INTO schema_migrations (id) VALUES (?)", [migration.id]);
    }
  } finally {
    await connection.query("SELECT RELEASE_LOCK('forgexd_migrations')").catch(() => undefined);
    connection.release();
  }
}
