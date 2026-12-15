from pyModbusTCP.server import ModbusServer
import time
import random
import math

# Lancement du serveur Modbus sur le port 502
server = ModbusServer("0.0.0.0", 502, no_block=True)

try:
    print("Démarrage de l'automate (Simulation avancée multi-fréquences)...")
    server.start()
    
    # Valeurs initiales au démarrage
    temp = 20.0
    pression = 100.0
    niveau = 500.0
    vitesse = 0.0
    
    t0 = time.time()
    
    while True:
        t = time.time() - t0
        
        # 1. Température (Cible : 80°C)
        # Combinaison d'une onde moyenne (t/5) et d'une onde très lente (t/14) pour créer des cycles irréguliers
        temp += (80.0 - temp) * 0.05 + 3.0 * math.sin(t / 5.0) + 2.0 * math.sin(t / 14.0) + random.uniform(-0.8, 0.8)
        
        # 2. Pression (Cible : 300 bars)
        pression += (300.0 - pression) * 0.1 + 15.0 * math.sin(t / 3.0) + 8.0 * math.sin(t / 11.0) + random.uniform(-3.0, 3.0)
        
        # 3. Niveau Cuve (Cible : 1500 L)
        # L'inertie est réduite (0.03) pour laisser les vagues s'exprimer plus largement
        niveau += (1500.0 - niveau) * 0.03 + 40.0 * math.sin(t / 8.0) + 25.0 * math.sin(t / 19.0) + random.uniform(-5.0, 5.0)
        
        # 4. Vitesse Moteur (Cible : 2500 tr/min)
        # Fortes variations nerveuses
        vitesse += (2500.0 - vitesse) * 0.1 + 120.0 * math.sin(t / 2.5) + 60.0 * math.sin(t / 7.0) + random.uniform(-15.0, 15.0)
        
        # Sécurité pour éviter les valeurs négatives
        valeurs_a_envoyer = [
            max(0, int(temp)), 
            max(0, int(pression)), 
            max(0, int(niveau)), 
            max(0, int(vitesse))
        ]
        
        # Écriture dans les registres 0, 1, 2 et 3
        server.data_bank.set_holding_registers(0, valeurs_a_envoyer)
        
        time.sleep(1)
        
except KeyboardInterrupt:
    print("Arrêt de l'automate.")
    server.stop()