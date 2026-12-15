const express = require('express');
const cors = require('cors');
const mariadb = require('mariadb');
const ModbusRTU = require('modbus-serial');
const cron = require('node-cron');
const { ExportToCsv } = require('export-to-csv');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
app.use(express.json());

const JWT_SECRET = 'super_secret_cle_usine_4_0';

const pool = mariadb.createPool({
    host: process.env.DB_HOST || 'db',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'root',
    database: process.env.DB_NAME || 'usine_connectee',
    connectionLimit: 5
});

// INITIALISATION DU COMPTE ADMIN + MIGRATION AUTO DES COLONNES MODBUS
const initDatabase = async () => {
    let conn;
    try {
        conn = await pool.getConnection();

        // Ajout automatique des nouvelles colonnes si la BDD existait déjà
        await conn.query("ALTER TABLE variables ADD COLUMN IF NOT EXISTS port INT NOT NULL DEFAULT 502");
        await conn.query("ALTER TABLE variables ADD COLUMN IF NOT EXISTS unit_id INT NOT NULL DEFAULT 1");
        await conn.query("ALTER TABLE variables ADD COLUMN IF NOT EXISTS type_donnee ENUM('UINT16', 'INT16', 'FLOAT32', 'BOOL') NOT NULL DEFAULT 'UINT16'");

        // Compte Admin par défaut uniquement (aucune variable pré-créée)
        const users = await conn.query("SELECT * FROM utilisateurs WHERE identifiant = 'admin'");
        if (users.length === 0) {
            const hash = await bcrypt.hash('admin', 10);
            await conn.query(
                "INSERT INTO utilisateurs (identifiant, mot_de_passe, role) VALUES (?, ?, ?)",
                ['admin', hash, 'admin']
            );
            console.log("Compte administrateur par défaut créé (admin / admin)");
        }
    } catch (err) {
        console.error("Erreur init BDD :", err.message);
    } finally {
        if (conn) conn.release();
    }
};
setTimeout(initDatabase, 5000);

// MIDDLEWARE DE SÉCURITÉ (Verrouillage par rôle)
const authorize = (roles = []) => {
    return (req, res, next) => {
        const authHeader = req.headers.authorization;
        if (!authHeader) return res.status(401).send("Accès refusé : Aucun jeton fourni.");

        const token = authHeader.split(' ')[1];
        try {
            const decoded = jwt.verify(token, JWT_SECRET);
            if (roles.length && !roles.includes(decoded.role)) {
                return res.status(403).send("Accès interdit : Privilèges insuffisants.");
            }
            req.user = decoded;
            next();
        } catch (err) {
            res.status(401).send("Jeton invalide ou expiré.");
        }
    };
};

// ROUTE : Connexion
app.post('/api/login', async (req, res) => {
    const { identifiant, mot_de_passe } = req.body;
    let conn;
    try {
        conn = await pool.getConnection();
        const users = await conn.query("SELECT * FROM utilisateurs WHERE identifiant = ?", [identifiant]);
        if (users.length === 0) return res.status(401).send("Identifiant introuvable.");

        const user = users[0];
        const match = await bcrypt.compare(mot_de_passe, user.mot_de_passe);
        if (!match) return res.status(401).send("Mot de passe incorrect.");

        const token = jwt.sign(
            { id: user.id, role: user.role, identifiant: user.identifiant },
            JWT_SECRET,
            { expiresIn: '8h' }
        );
        res.json({ token, role: user.role });
    } catch (err) { res.status(500).send(err.message); } finally { if (conn) conn.release(); }
});

// ROUTE : Création d'utilisateurs (Réservé ADMIN)
app.post('/api/users', authorize(['admin']), async (req, res) => {
    const { identifiant, mot_de_passe, role } = req.body;
    let conn;
    try {
        conn = await pool.getConnection();
        const hash = await bcrypt.hash(mot_de_passe, 10);
        await conn.query("INSERT INTO utilisateurs (identifiant, mot_de_passe, role) VALUES (?, ?, ?)", [identifiant, hash, role]);
        res.status(201).send("Utilisateur créé");
    } catch (err) { res.status(500).send("Erreur lors de la création (Identifiant déjà existant ?)"); } finally { if (conn) conn.release(); }
});

// ROUTES PROTÉGÉES - LECTURE
app.get('/api/variables', authorize(['admin', 'operateur', 'maintenance', 'guest']), async (req, res) => {
    let conn;
    try { conn = await pool.getConnection(); res.json(await conn.query("SELECT * FROM variables")); }
    catch (err) { res.status(500).send(err.message); } finally { if (conn) conn.release(); }
});

app.get('/api/mesures/:id', authorize(['admin', 'operateur', 'maintenance', 'guest']), async (req, res) => {
    let conn;
    try {
        conn = await pool.getConnection();
        res.json(await conn.query(
            "SELECT * FROM (SELECT * FROM mesures WHERE variable_id = ? ORDER BY horodatage DESC LIMIT 30) sub ORDER BY horodatage ASC",
            [req.params.id]
        ));
    } catch (err) { res.status(500).send(err.message); } finally { if (conn) conn.release(); }
});

app.get('/api/predictions/:id', authorize(['admin', 'operateur', 'maintenance', 'guest']), async (req, res) => {
    let conn;
    try {
        conn = await pool.getConnection();
        res.json(await conn.query(
            "SELECT * FROM predictions WHERE variable_id = ? ORDER BY horodatage DESC LIMIT 1",
            [req.params.id]
        ));
    } catch (err) { res.status(500).send(err.message); } finally { if (conn) conn.release(); }
});

// AJOUT DE VARIABLE (Admin & Opérateur)
app.post('/api/variables', authorize(['admin', 'operateur']), async (req, res) => {
    const {
        nom,
        ip_automate,
        port = 502,
        unit_id = 1,
        registre,
        type_donnee = 'UINT16',
        frequence_ms,
        seuil_max,
        seuil_min
    } = req.body;

    let conn;
    try {
        conn = await pool.getConnection();
        await conn.query(
            "INSERT INTO variables (nom, ip_automate, port, unit_id, registre, type_donnee, frequence_ms, seuil_max, seuil_min) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [nom, ip_automate, parseInt(port) || 502, parseInt(unit_id) || 1, parseInt(registre), type_donnee, parseInt(frequence_ms), parseFloat(seuil_max), parseFloat(seuil_min)]
        );
        res.status(201).send("Variable ajoutée");
    } catch (err) { res.status(500).send(err.message); } finally { if (conn) conn.release(); }
});

// MODIFICATION DES SEUILS D'UNE VARIABLE (Admin & Opérateur)
app.put('/api/variables/:id', authorize(['admin', 'operateur']), async (req, res) => {
    const { seuil_min, seuil_max } = req.body;
    let conn;
    try {
        conn = await pool.getConnection();
        await conn.query(
            "UPDATE variables SET seuil_min = ?, seuil_max = ? WHERE id = ?",
            [parseFloat(seuil_min), parseFloat(seuil_max), req.params.id]
        );
        res.status(200).send("Seuils mis à jour");
    } catch (err) { res.status(500).send(err.message); } finally { if (conn) conn.release(); }
});

// SUPPRESSION D'UNE VARIABLE (Admin & Opérateur)
app.delete('/api/variables/:id', authorize(['admin', 'operateur']), async (req, res) => {
    let conn;
    try {
        conn = await pool.getConnection();
        await conn.query("DELETE FROM variables WHERE id = ?", [req.params.id]);
        res.status(200).send("Variable supprimée");
    } catch (err) { res.status(500).send(err.message); } finally { if (conn) conn.release(); }
});

// EXPORT CSV (Interdit au Guest)
app.get('/api/export/:variableId', authorize(['admin', 'operateur', 'maintenance']), async (req, res) => {
    const { dateDebut, dateFin } = req.query;
    let conn;
    try {
        conn = await pool.getConnection();
        const rows = await conn.query(
            "SELECT v.nom, m.valeur, m.horodatage FROM mesures m JOIN variables v ON m.variable_id = v.id WHERE m.variable_id = ? AND m.horodatage BETWEEN ? AND ? ORDER BY m.horodatage ASC",
            [req.params.variableId, dateDebut, dateFin]
        );
        if (rows.length === 0) return res.status(404).send("Aucune donnée.");
        const options = { fieldSeparator: ';', quoteStrings: '"', decimalSeparator: ',', showLabels: true, useTextFile: false, useBom: true, headers: ['Variable', 'Valeur', 'Date Heure'] };
        const csvExporter = new ExportToCsv(options);
        const dataToExport = rows.map(row => ({ Variable: row.nom, Valeur: row.valeur, Date: new Date(row.horodatage).toLocaleString('fr-FR') }));
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="export_historique.csv"`);
        res.send(csvExporter.generateCsv(dataToExport, true));
    } catch (err) { res.status(500).send("Erreur"); } finally { if (conn) conn.release(); }
});

// Route prédiction (IA Interne Python)
app.post('/api/predictions/:id', async (req, res) => {
    let conn;
    try {
        conn = await pool.getConnection();
        await conn.query("INSERT INTO predictions (variable_id, valeur_predite) VALUES (?, ?)", [req.params.id, req.body.valeur_predite]);
        res.status(201).send("OK");
    } catch (err) { res.status(500).send(err.message); } finally { if (conn) conn.release(); }
});

// FONCTION DE LECTURE MODBUS UNIVERSELLE (avec Timeout, Unit ID et décodage de type)
async function lireVariableModbus(v) {
    const client = new ModbusRTU();
    client.setTimeout(1500);
    try {
        await client.connectTCP(v.ip_automate, { port: v.port || 502 });
        client.setID(v.unit_id ?? 1);

        let valeur;
        switch (v.type_donnee) {
            case 'BOOL': {
                const res = await client.readCoils(v.registre, 1);
                valeur = res.data[0] ? 1 : 0;
                break;
            }
            case 'INT16': {
                const res = await client.readHoldingRegisters(v.registre, 1);
                valeur = res.buffer.readInt16BE(0);
                break;
            }
            case 'FLOAT32': {
                const res = await client.readHoldingRegisters(v.registre, 2);
                valeur = Number(res.buffer.readFloatBE(0).toFixed(3));
                break;
            }
            case 'UINT16':
            default: {
                const res = await client.readHoldingRegisters(v.registre, 1);
                valeur = res.data[0];
                break;
            }
        }
        return valeur;
    } finally {
        try { client.close(() => {}); } catch (_) {}
    }
}

// Tâche périodique d'acquisition Modbus TCP (en parallèle, non bloquante)
let pollingEnCours = false;
cron.schedule('*/2 * * * * *', async () => {
    if (pollingEnCours) return;
    pollingEnCours = true;
    let conn;
    try {
        conn = await pool.getConnection();
        const variables = await conn.query("SELECT * FROM variables");

        await Promise.allSettled(variables.map(async (v) => {
            try {
                const valeur = await lireVariableModbus(v);
                if (valeur !== undefined && !Number.isNaN(valeur)) {
                    await conn.query("INSERT INTO mesures (variable_id, valeur) VALUES (?, ?)", [v.id, valeur]);
                }
            } catch (e) {
                console.error(`[Modbus] Échec sur "${v.nom}" (${v.ip_automate}:${v.port || 502}, ID ${v.unit_id ?? 1}, Reg ${v.registre}) : ${e.message}`);
            }
        }));
    } catch (err) {
        console.error("[Cron] Erreur BDD :", err.message);
    } finally {
        if (conn) conn.release();
        pollingEnCours = false;
    }
});

app.listen(3000, () => console.log('Backend SCADA Modbus universel démarré sur le port 3000'));