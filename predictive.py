import requests
import time
import numpy as np

API_URL = "http://localhost:3000/api"
ORDRE_ARX = 3
LAMBDA_RIDGE = 1.0  # Stabilise l'inversion matricielle contre le bruit (augmenter à 5.0 ou 10.0 si trop nerveux)

def get_token():
    try:
        res = requests.post(f"{API_URL}/login", json={"identifiant": "admin", "mot_de_passe": "admin"})
        if res.status_code == 200:
            return res.json()["token"]
    except Exception:
        pass
    return None

def predire_arx(historique):
    if len(historique) < ORDRE_ARX + 5:
        return None

    y = np.array(historique, dtype=float)
    moyenne = np.mean(y)
    y_centre = y - moyenne  # On travaille autour de 0 pour éviter les dérives

    X, Y = [], []
    for i in range(len(y_centre) - ORDRE_ARX):
        X.append(y_centre[i : i + ORDRE_ARX])
        Y.append(y_centre[i + ORDRE_ARX])

    X = np.array(X)
    Y = np.array(Y)

    # Régression Ridge : (X^T X + lambda * I)^-1 * X^T Y
    identite = np.eye(ORDRE_ARX)
    try:
        theta = np.linalg.solve(X.T @ X + LAMBDA_RIDGE * identite, X.T @ Y)
    except np.linalg.LinAlgError:
        return None

    derniers_points = y_centre[-ORDRE_ARX:]
    prediction = moyenne + np.dot(derniers_points, theta)

    return float(prediction)

print("Démarrage de l'IA Prédictive (ARX d'ordre 3 + Ridge + JWT)...")
token = None

while True:
    try:
        if not token:
            token = get_token()
            if not token:
                print("En attente du backend pour l'authentification...")
                time.sleep(2)
                continue

        headers = {"Authorization": f"Bearer {token}"}
        reponse_vars = requests.get(f"{API_URL}/variables", headers=headers)

        if reponse_vars.status_code == 401:
            token = None  # Renouvelle le token s'il expire
            continue

        if reponse_vars.status_code == 200:
            for v in reponse_vars.json():
                reponse_mesures = requests.get(f"{API_URL}/mesures/{v['id']}", headers=headers)

                if reponse_mesures.status_code == 200:
                    valeurs = [m['valeur'] for m in reponse_mesures.json()]
                    prediction = predire_arx(valeurs)

                    if prediction is not None:
                        prediction_nettoyee = max(0.0, prediction)
                        requests.post(
                            f"{API_URL}/predictions/{v['id']}",
                            json={'valeur_predite': prediction_nettoyee}
                        )
                        print(f"[{v['nom']}] ARX Ridge -> Prédiction : {prediction_nettoyee:.2f}")

    except requests.exceptions.ConnectionError:
        print("En attente du backend Node.js...")
    except Exception as e:
        print(f"Erreur d'analyse : {e}")

    time.sleep(1)