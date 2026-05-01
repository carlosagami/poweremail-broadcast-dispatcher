function createBridgeRepository(db) {
  return {
    async ping() {
      await db.query("SELECT 1");
    },

    async createLaunchJob(payload, bridgeWorkerId) {
      const sql = `
        INSERT INTO control_plane.sendy_launch_jobs (
          dispatch_id,
          dispatch_campaign_id,
          tenant_id,
          tenant_key,
          sendy_campaign_id,
          flow_type,
          source_system,
          source_object_id,
          expected_domain,
          subject,
          launch_state,
          bridge_worker_id,
          payload_json
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          'accepted', $11, $12::jsonb
        )
        ON CONFLICT (dispatch_id)
        DO UPDATE
          SET dispatch_campaign_id = EXCLUDED.dispatch_campaign_id,
              tenant_id = EXCLUDED.tenant_id,
              tenant_key = EXCLUDED.tenant_key,
              sendy_campaign_id = EXCLUDED.sendy_campaign_id,
              flow_type = EXCLUDED.flow_type,
              source_system = EXCLUDED.source_system,
              source_object_id = EXCLUDED.source_object_id,
              expected_domain = EXCLUDED.expected_domain,
              subject = EXCLUDED.subject,
              bridge_worker_id = EXCLUDED.bridge_worker_id,
              payload_json = EXCLUDED.payload_json
        RETURNING launch_job_id, launch_state
      `;
      const params = [
        payload.dispatch_id,
        payload.dispatch_campaign_id || null,
        payload.tenant_id,
        payload.tenant_key,
        payload.sendy_campaign_id,
        payload.flow_type || "broadcast",
        payload.source_system || "sendy.dispatcher",
        payload.source_object_id || null,
        payload.expected_domain || null,
        payload.subject || null,
        bridgeWorkerId,
        JSON.stringify(payload),
      ];
      const { rows } = await db.query(sql, params);
      return rows[0];
    },

    async setLaunchJobState(launchJobId, state, fields = {}) {
      const setClauses = ["launch_state = $2"];
      const params = [launchJobId, state];
      let idx = 3;

      const impliedTimestampField = {
        accepted: "accepted_at",
        triggered: "triggered_at",
        completed: "completed_at",
        failed: "failed_at",
      }[state];

      if (impliedTimestampField && !fields[impliedTimestampField]) {
        fields[impliedTimestampField] = new Date().toISOString();
      }

      for (const [key, value] of Object.entries(fields)) {
        setClauses.push(`${key} = $${idx}`);
        params.push(value);
        idx += 1;
      }

      const sql = `
        UPDATE control_plane.sendy_launch_jobs
           SET ${setClauses.join(", ")}
         WHERE launch_job_id = $1
      `;
      await db.query(sql, params);
    },
  };
}

module.exports = { createBridgeRepository };
