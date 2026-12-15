SCADA Web — Supervision Industrielle (Modbus TCP)

Application web de supervision industrielle permettant de connecter n'importe quel automate Modbus TCP, de visualiser les données en temps réel, de gérer des alarmes et d'exporter l'historique en CSV.

Fonctionnalités

Modbus TCP universel : configuration par capteur (IP, Port, Unit ID, Registre) pour les types UINT16, INT16, FLOAT32 et BOOL.

Graphiques adaptés : courbes temps réel avec seuils Min/Max et prédictions IA pour les valeurs numériques ; chronogramme (0/1) avec alarme configurable sur 0 ou 1 pour les booléens.

Export CSV : téléchargement de l'historique directement depuis chaque graphique.

Gestion des rôles (JWT) : admin, operateur, maintenance et guest.

Stack technique

Frontend : HTML5, Bootstrap 5, Chart.js

Backend : Node.js, Express, modbus-serial

Base de données : MariaDB

Déploiement : Docker & Docker Compose

Lancement rapide

Prérequis : Docker Desktop lancé.

git clone <url-du-depot>
cd <nom-du-dossier>
docker compose up --build -d


Accès : http://localhost

Compte par défaut : admin / admin

(Pour réinitialiser la base de données : docker compose down -v && docker compose up --build -d)

Accès depuis le réseau local

Récupérer l'IPv4 du PC serveur avec ipconfig.

Autoriser les ports 80 et 3000 dans le pare-feu Windows si besoin.

Ouvrir http://<IP_DU_SERVEUR> depuis un autre appareil du même réseau.

Connexion à un automate

Dans l'onglet Déclarer un capteur :

IP : IP de l'automate (ou host.docker.internal pour un simulateur local).

Port : 502 | Unit ID : 1 (ou 255).

Registre : adresse mémoire (ex : %MW100 → 100).

Logs de diagnostic Modbus : docker compose logs -f backend