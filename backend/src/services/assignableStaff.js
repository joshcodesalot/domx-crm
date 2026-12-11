const pool = require('../db/pool');

const ASSIGNABLE_SALE_ROLES = ['chatter', 'team_leader', 'manager', 'owner'];

async function listAssignableStaff(db = pool) {
  const result = await db.query(
    `SELECT id, name, role
     FROM users
     WHERE status = 'active' AND role = ANY($1::text[])
     ORDER BY name ASC, id ASC`,
    [ASSIGNABLE_SALE_ROLES]
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    role: row.role,
  }));
}

async function findAssignableUser(db, userId) {
  if (!userId) return null;
  const result = await db.query(
    `SELECT id, name, email, role
     FROM users
     WHERE id = $1 AND status = 'active' AND role = ANY($2::text[])`,
    [userId, ASSIGNABLE_SALE_ROLES]
  );
  return result.rows[0] || null;
}

module.exports = {
  ASSIGNABLE_SALE_ROLES,
  listAssignableStaff,
  findAssignableUser,
};
