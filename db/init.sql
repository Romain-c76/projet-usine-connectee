CREATE DATABASE IF NOT EXISTS usine_connectee;
USE usine_connectee;

CREATE TABLE IF NOT EXISTS utilisateurs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    identifiant VARCHAR(50) UNIQUE NOT NULL,
    mot_de_passe VARCHAR(255) NOT NULL,
    role ENUM('admin', 'operateur', 'maintenance', 'guest') NOT NULL
);

CREATE TABLE IF NOT EXISTS variables (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nom VARCHAR(50) NOT NULL,
    ip_automate VARCHAR(50) NOT NULL,
    port INT NOT NULL DEFAULT 502,
    unit_id INT NOT NULL DEFAULT 1,
    registre INT NOT NULL,
    type_donnee ENUM('UINT16', 'INT16', 'FLOAT32', 'BOOL') NOT NULL DEFAULT 'UINT16',
    frequence_ms INT NOT NULL,
    seuil_max FLOAT NOT NULL,
    seuil_min FLOAT NOT NULL
);

CREATE TABLE IF NOT EXISTS mesures (
    id INT AUTO_INCREMENT PRIMARY KEY,
    variable_id INT,
    valeur FLOAT NOT NULL,
    horodatage TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (variable_id) REFERENCES variables(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS predictions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    variable_id INT,
    valeur_predite FLOAT NOT NULL,
    horodatage TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (variable_id) REFERENCES variables(id) ON DELETE CASCADE
);