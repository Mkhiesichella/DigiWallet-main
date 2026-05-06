const { Pool } = require("pg");
require("dotenv").config();

const pool = new Pool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    port: process.env.DB_PORT || 5432,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || "DigiWallet",
    max: 10, // connectionLimit equivalent
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 0,
});

const testConnection = async () => {
    try {
        const connection = await pool.getConnection();
        console.log("Database connection established successfully.");
        connection.release();
    } catch (error) {
        console.error("Error connecting to the database:", error);
        return false;
    }
};

module.exports = { pool, testConnection };
