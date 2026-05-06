/**
 * Logging Middleware
 * Mencatat operasi POST, PATCH/PUT, dan DELETE ke database
 */

const { pool } = require("../database/config");

const loggingMiddleware = (req, res, next) => {
    const methodsToLog = ["POST", "PUT", "PATCH", "DELETE"];
    if (!methodsToLog.includes(req.method)) return next();

    console.log(
        `[LOGGING] Intercepting ${req.method} ${req.originalUrl || req.url}`,
    );

    const originalSend = res.send;
    const originalJson = res.json;
    let responseBody = null;

    res.send = function (body) {
        responseBody = body;
        return originalSend.call(this, body);
    };
    res.json = function (body) {
        responseBody = JSON.stringify(body);
        return originalJson.call(this, body);
    };

    res.on("finish", async () => {
        console.log(
            `[LOGGING] Response finished for ${req.method} ${req.originalUrl || req.url}, status: ${res.statusCode}`,
        );
        try {
            await pool.query(
                `INSERT INTO logs (operation_type, http_status_code, response, endpoint)
                 VALUES ($1, $2, $3, $4)`,
                [
                    req.method,
                    res.statusCode,
                    removeSensitiveData(responseBody),
                    req.originalUrl || req.url,
                ],
            );
            console.log(
                `[LOGGING] ✓ Log saved to database for ${req.method} ${req.originalUrl || req.url}`,
            );
        } catch (error) {
            console.error("Error saving log to database:", error.message);
        }
    });

    next();
};

const removeSensitiveData = (response) => {
    if (!response) return null;
    try {
        let sanitized =
            typeof response === "string" ? response : JSON.stringify(response);
        sanitized = sanitized.replace(
            /"token"\s*:\s*"[^"]*"/gi,
            '"token":"***REDACTED***',
        );
        sanitized = sanitized.replace(
            /"token"\s*:\s*'[^']*'/gi,
            '"token":"***REDACTED***',
        );
        sanitized = sanitized.replace(
            /"password"\s*:\s*"[^"]*"/gi,
            '"password":"***REDACTED***',
        );
        sanitized = sanitized.replace(
            /"password"\s*:\s*'[^']*'/gi,
            '"password":"***REDACTED***',
        );
        sanitized = sanitized.replace(
            /"authorization"\s*:\s*"[^"]*"/gi,
            '"authorization":"***REDACTED***',
        );
        sanitized = sanitized.replace(
            /"authorization"\s*:\s*'[^']*'/gi,
            '"authorization":"***REDACTED***',
        );
        return truncateResponse(sanitized);
    } catch (error) {
        console.error("Error removing sensitive data:", error.message);
        return truncateResponse(response);
    }
};

const truncateResponse = (response, maxLength = 5000) => {
    if (!response) return null;
    const responseStr =
        typeof response === "string" ? response : JSON.stringify(response);
    return responseStr.length > maxLength
        ? responseStr.substring(0, maxLength) + "... [TRUNCATED]"
        : responseStr;
};

const LogService = {
    async getAllLogs(page = 1, limit = 10, filters = {}) {
        let query = "SELECT * FROM logs WHERE 1=1";
        const params = [];
        let idx = 1;

        if (filters.operation_type) {
            query += ` AND operation_type = $${idx++}`;
            params.push(filters.operation_type);
        }
        if (filters.http_status_code) {
            query += ` AND http_status_code = $${idx++}`;
            params.push(filters.http_status_code);
        }
        if (filters.endpoint) {
            query += ` AND endpoint ILIKE $${idx++}`;
            params.push(`%${filters.endpoint}%`);
        }
        if (filters.start_date) {
            query += ` AND created_at >= $${idx++}`;
            params.push(filters.start_date);
        }
        if (filters.end_date) {
            query += ` AND created_at <= $${idx++}`;
            params.push(filters.end_date);
        }

        const countResult = await pool.query(
            query.replace("SELECT *", "SELECT COUNT(*) AS total"),
            params,
        );
        const total = parseInt(countResult.rows[0].total);

        const offset = (page - 1) * limit;
        query += ` ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx++}`;
        params.push(limit, offset);

        const rows = await pool.query(query, params);
        return {
            data: rows.rows,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        };
    },

    async getLogById(id) {
        const result = await pool.query("SELECT * FROM logs WHERE id = $1", [
            id,
        ]);
        return result.rows[0] || null;
    },

    async getLogsByUserId(userId, page = 1, limit = 10) {
        // Note: This uses JSON extraction — ensure your response column stores JSON with user_id
        const offset = (page - 1) * limit;
        const rows = await pool.query(
            `SELECT * FROM logs 
             WHERE response::jsonb -> 'involved_parties' ->> 'user_id' = $1
             ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
            [String(userId), limit, offset],
        );
        const countResult = await pool.query(
            `SELECT COUNT(*) AS total FROM logs 
             WHERE response::jsonb -> 'involved_parties' ->> 'user_id' = $1`,
            [String(userId)],
        );
        const total = parseInt(countResult.rows[0].total);
        return {
            data: rows.rows,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        };
    },

    async deleteOldLogs(days = 30) {
        // PostgreSQL equivalent of DATE_SUB(NOW(), INTERVAL ? DAY)
        const result = await pool.query(
            `DELETE FROM logs WHERE created_at < NOW() - ($1 || ' days')::INTERVAL`,
            [days],
        );
        return result.rowCount;
    },
};

module.exports = { loggingMiddleware, LogService };
