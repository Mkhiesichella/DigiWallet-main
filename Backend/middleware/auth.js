// auth.js
// Middleware for authentication and role-based access control
const { pool } = require("../database/config");

async function authMiddleware(req, res, next) {
    const authHeader = req.headers["authorization"];
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res
            .status(401)
            .json({
                message: "Tidak memiliki wewenang: Token tidak ditemukan",
            });
    }
    const token = authHeader.replace("Bearer ", "");

    const result = await pool.query(
        "SELECT s.*, u.role FROM sessions s JOIN users u ON s.user_id = u.id WHERE s.token = $1",
        [token],
    );
    if (result.rows.length === 0) {
        return res
            .status(401)
            .json({ message: "Tidak memiliki wewenang: Sesi tidak valid" });
    }
    const session = result.rows[0];
    const now = new Date();
    const expiredAt = new Date(session.expired_at);
    if (expiredAt < now) {
        const diffDays = (now - expiredAt) / (1000 * 60 * 60 * 24);
        if (diffDays > 7) {
            return res
                .status(403)
                .json({
                    message:
                        "Tidak memiliki wewenang: Sesi telah kadaluarsa dan user diblokir (lebih dari 7 hari)",
                });
        }
        return res
            .status(403)
            .json({
                message: "Tidak memiliki wewenang: Sesi telah kadaluarsa",
            });
    }
    req.user = { id: session.user_id, role: session.role };
    req.session = session;
    next();
}

function requireRole(role) {
    return (req, res, next) => {
        if (!req.user || req.user.role !== role) {
            return res
                .status(403)
                .json({ message: "Tidak memiliki wewenang: Akses ditolak" });
        }
        next();
    };
}

module.exports = { authMiddleware, requireRole };
