// migrate_add_default_password.js
const { pool } = require("./database/config");
const bcrypt = require("bcryptjs");

async function migrate() {
    const defaultPassword = "changeme";
    const hashed = await bcrypt.hash(defaultPassword, 10);

    const result = await pool.query(
        "SELECT id FROM users WHERE password IS NULL OR password = ''",
    );
    const users = result.rows;

    for (const user of users) {
        await pool.query("UPDATE users SET password = $1 WHERE id = $2", [
            hashed,
            user.id,
        ]);
        console.log(`User ID ${user.id} updated with default password.`);
    }

    if (users.length === 0) {
        console.log("No users need migration.");
    } else {
        console.log("Migration complete. Default password: changeme");
    }
    process.exit(0);
}

migrate().catch((err) => {
    console.error("Migration error:", err);
    process.exit(1);
});
