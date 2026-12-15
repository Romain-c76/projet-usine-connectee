const API_URL = `http://${window.location.hostname}:3000/api`;
let charts = {};
let variablesList = {};
let activeIntervals = [];
let exportModalInstance = null;

Chart.defaults.color = '#cbd5e1';
Chart.defaults.scale.grid.color = '#334155';
Chart.defaults.font.family = "'Inter', sans-serif";

function getAuthHeaders() {
    const token = localStorage.getItem('token');
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
    };
}

function checkAuthError(res) {
    if (res.status === 401 || res.status === 403) {
        logout();
        throw new Error("Accès refusé");
    }
    return res;
}

// Bascule dynamique du formulaire capteur (Seuils Min/Max vs Alarme Booléenne 0/1)
function updateSensorFormAlarmFields() {
    const typeSelect = document.getElementById('type_donnee');
    if (!typeSelect) return;

    const isBool = (typeSelect.value === 'BOOL');
    const analogSection = document.getElementById('analogAlarmSection');
    const boolSection = document.getElementById('boolAlarmSection');
    const minInput = document.getElementById('seuil_min');
    const maxInput = document.getElementById('seuil_max');

    analogSection.classList.toggle('d-none', isBool);
    boolSection.classList.toggle('d-none', !isBool);

    minInput.required = !isBool;
    maxInput.required = !isBool;
}

document.getElementById('type_donnee').addEventListener('change', updateSensorFormAlarmFields);

// Navigation entre les pages
window.showPage = (pageName) => {
    document.querySelectorAll('.app-page').forEach(p => p.classList.add('d-none'));
    document.querySelectorAll('#mainNav .nav-link').forEach(btn => btn.classList.remove('active'));

    const targetPage = document.getElementById(`page-${pageName}`);
    const targetNav = document.getElementById(`nav-${pageName}`);
    if (targetPage) targetPage.classList.remove('d-none');
    if (targetNav) targetNav.classList.add('active');
};

// Connexion
document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifiant = document.getElementById('login_id').value;
    const mot_de_passe = document.getElementById('login_pwd').value;

    try {
        const res = await fetch(`${API_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifiant, mot_de_passe })
        });

        if (res.ok) {
            const data = await res.json();
            localStorage.setItem('token', data.token);
            localStorage.setItem('role', data.role);
            document.getElementById('loginError').classList.add('d-none');
            configureUI();
            loadVariables();
        } else {
            document.getElementById('loginError').classList.remove('d-none');
        }
    } catch (err) { console.error(err); }
});

function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    document.getElementById('appSection').classList.add('d-none');
    document.getElementById('loginSection').classList.remove('d-none');
    activeIntervals.forEach(clearInterval);
    activeIntervals = [];
}
document.getElementById('btnLogout').addEventListener('click', logout);

function configureUI() {
    const token = localStorage.getItem('token');
    if (!token) return;
    const role = localStorage.getItem('role');

    document.getElementById('loginSection').classList.add('d-none');
    document.getElementById('appSection').classList.remove('d-none');

    const badge = document.getElementById('userRoleBadge');
    badge.textContent = role;
    badge.className = 'text-uppercase fw-bold ' +
        (role === 'admin' ? 'text-info' : role === 'operateur' ? 'text-primary' : 'text-success');

    document.getElementById('nav-admin-item').classList.toggle('d-none', role !== 'admin');
    document.getElementById('nav-add-sensor-item').classList.toggle('d-none', role !== 'admin' && role !== 'operateur');

    updateSensorFormAlarmFields();
    showPage('dashboard');
}

// Création d'utilisateur (Page Utilisateurs)
document.getElementById('createUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = document.getElementById('userCreateFeedback');
    const payload = {
        identifiant: document.getElementById('new_user_id').value,
        mot_de_passe: document.getElementById('new_user_pwd').value,
        role: document.getElementById('new_user_role').value
    };

    const res = await fetch(`${API_URL}/users`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
    });

    checkAuthError(res);
    feedback.classList.remove('d-none', 'alert-success', 'alert-danger');
    if (res.ok) {
        feedback.classList.add('alert-success');
        feedback.textContent = `Compte "${payload.identifiant}" (${payload.role}) créé avec succès.`;
        document.getElementById('createUserForm').reset();
    } else {
        feedback.classList.add('alert-danger');
        feedback.textContent = "Erreur lors de la création (identifiant déjà existant ?).";
    }
});

// Ajout d'un capteur (Page Déclarer un capteur)
document.getElementById('addVariableForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const typeDonnee = document.getElementById('type_donnee').value;
    const isBool = (typeDonnee === 'BOOL');

    // Pour un BOOL, on stocke l'état d'alarme (-1: OFF, 0: alarme sur 0, 1: alarme sur 1) dans seuil_max
    const seuilMin = isBool ? 0 : document.getElementById('seuil_min').value;
    const seuilMax = isBool ? document.getElementById('bool_alarm_state').value : document.getElementById('seuil_max').value;

    const payload = {
        nom: document.getElementById('nom').value,
        ip_automate: document.getElementById('ip').value,
        port: document.getElementById('port').value,
        unit_id: document.getElementById('unit_id').value,
        registre: document.getElementById('registre').value,
        type_donnee: typeDonnee,
        frequence_ms: document.getElementById('freq').value,
        seuil_min: seuilMin,
        seuil_max: seuilMax
    };

    const res = await fetch(`${API_URL}/variables`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
    });

    checkAuthError(res);
    if (res.ok) {
        document.getElementById('addVariableForm').reset();
        document.getElementById('port').value = 502;
        document.getElementById('unit_id').value = 1;
        document.getElementById('freq').value = 2000;
        updateSensorFormAlarmFields();
        await loadVariables();
        showPage('dashboard');
    }
});

// Modification de l'état d'alarme BOOL (enregistré en BDD via PUT /api/variables/:id)
window.updateBoolAlarmState = async (variableId) => {
    const selectEl = document.getElementById(`bool-alarm-select-${variableId}`);
    if (!selectEl) return;

    const alarmState = parseFloat(selectEl.value);
    const res = await fetch(`${API_URL}/variables/${variableId}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ seuil_min: 0, seuil_max: alarmState })
    });
    checkAuthError(res);

    if (res.ok) {
        variablesList[variableId].seuil_max = alarmState;
        updateChart(variableId);
    }
};

// Chargement des graphiques adaptés au type de donnée
async function loadVariables() {
    activeIntervals.forEach(clearInterval);
    activeIntervals = [];

    const res = await fetch(`${API_URL}/variables`, { headers: getAuthHeaders() });
    checkAuthError(res);
    const variables = await res.json();

    const role = localStorage.getItem('role');
    const canEdit = (role === 'admin' || role === 'operateur');
    const canExport = (role === 'admin' || role === 'operateur' || role === 'maintenance');

    const container = document.getElementById('chartsContainer');
    container.innerHTML = '';
    variablesList = {};

    if (variables.length === 0) {
        container.innerHTML = `
            <div class="col-12 text-center py-5">
                <i class="bi bi-diagram-3" style="font-size: 3.5rem; color: #64748b;"></i>
                <h5 class="text-white mt-3">Aucune variable supervisée</h5>
                <p style="color: #94a3b8;" class="mb-3">Ajoutez un capteur ou un automate pour démarrer l'acquisition Modbus TCP.</p>
                ${canEdit ? `<button class="btn btn-primary" onclick="showPage('add-sensor')"><i class="bi bi-plus-circle me-1"></i>Déclarer un capteur</button>` : ''}
            </div>
        `;
        return;
    }

    variables.forEach(v => {
        variablesList[v.id] = v;
        const isBool = (v.type_donnee === 'BOOL');
        const isInt = (v.type_donnee === 'UINT16' || v.type_donnee === 'INT16');

        const exportBtnHtml = canExport ? `
            <button onclick="openExportModal(${v.id})" class="btn btn-outline-success btn-sm" title="Exporter l'historique CSV">
                <i class="bi bi-download"></i> CSV
            </button>
        ` : '';

        const deleteBtnHtml = canEdit ? `
            <button onclick="deleteVariable(${v.id})" class="btn btn-outline-danger btn-sm" title="Supprimer la variable">
                <i class="bi bi-trash"></i>
            </button>
        ` : '';

        let controlsHtml = '';
        if (isBool) {
            const alarmVal = (v.seuil_max === 0 || v.seuil_max === 1) ? v.seuil_max : -1;
            const alarmLabel = alarmVal === 1 ? 'Alarme sur 1' : alarmVal === 0 ? 'Alarme sur 0' : 'Alarme OFF';

            controlsHtml = canEdit ? `
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <select id="bool-alarm-select-${v.id}" onchange="updateBoolAlarmState(${v.id})" class="form-select form-select-sm" style="width: auto;" title="État déclenchant l'alarme">
                        <option value="-1" ${alarmVal === -1 ? 'selected' : ''}>Alarme : OFF</option>
                        <option value="1" ${alarmVal === 1 ? 'selected' : ''}>Alarme sur 1</option>
                        <option value="0" ${alarmVal === 0 ? 'selected' : ''}>Alarme sur 0</option>
                    </select>
                    ${exportBtnHtml}
                    ${deleteBtnHtml}
                </div>
            ` : `
                <div class="d-flex align-items-center gap-2">
                    <span class="badge bg-dark border border-secondary text-light">${alarmLabel}</span>
                    ${exportBtnHtml}
                </div>
            `;
        } else if (canEdit) {
            controlsHtml = `
                <div class="d-flex align-items-center gap-1 flex-wrap">
                    <span style="color: #cbd5e1;" class="small">Min:</span>
                    <input type="number" step="any" id="min-${v.id}" value="${v.seuil_min}" class="form-control form-control-sm text-center" style="width: 72px;">
                    <span style="color: #cbd5e1;" class="small ms-1">Max:</span>
                    <input type="number" step="any" id="max-${v.id}" value="${v.seuil_max}" class="form-control form-control-sm text-center" style="width: 72px;">
                    <button id="save-btn-${v.id}" onclick="updateSeuils(${v.id})" class="btn btn-outline-info btn-sm ms-1" title="Enregistrer les seuils">
                        <i class="bi bi-check-lg"></i>
                    </button>
                    ${exportBtnHtml}
                    ${deleteBtnHtml}
                </div>
            `;
        } else {
            controlsHtml = `
                <div class="d-flex align-items-center gap-2">
                    <span class="badge bg-dark border border-secondary text-light">Min: ${v.seuil_min}</span>
                    <span class="badge bg-dark border border-secondary text-light">Max: ${v.seuil_max}</span>
                    ${exportBtnHtml}
                </div>
            `;
        }

        const div = document.createElement('div');
        div.className = 'col-xl-6 mb-4';
        div.innerHTML = `
            <div class="card h-100" id="card-${v.id}">
                <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2" id="header-${v.id}">
                    <div>
                        <span class="text-white fw-semibold">
                            <i class="bi ${isBool ? 'bi-toggle-on text-success' : 'bi-broadcast text-info'} me-2"></i>${v.nom}
                        </span>
                        <div class="small" style="color: #94a3b8;">
                            ${v.ip_automate}:${v.port || 502} • ID:${v.unit_id ?? 1} • Reg:${v.registre} (${v.type_donnee || 'UINT16'})
                        </div>
                    </div>
                    ${controlsHtml}
                </div>
                <div class="card-body">
                    <canvas id="chart-${v.id}"></canvas>
                </div>
            </div>
        `;
        container.appendChild(div);

        const ctx = document.getElementById(`chart-${v.id}`).getContext('2d');

        if (isBool) {
            charts[v.id] = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: [],
                    datasets: [{
                        label: 'État logique (0 / 1)',
                        data: [],
                        borderColor: '#10b981',
                        backgroundColor: 'rgba(16, 185, 129, 0.15)',
                        borderWidth: 2.5,
                        fill: true,
                        stepped: true,
                        tension: 0,
                        pointRadius: 2,
                        pointHitRadius: 10
                    }]
                },
                options: {
                    animation: false,
                    plugins: { legend: { labels: { usePointStyle: true, boxWidth: 8 } } },
                    scales: {
                        y: {
                            min: -0.1,
                            max: 1.1,
                            ticks: {
                                stepSize: 1,
                                callback: (val) => (val === 1 || val === 0) ? String(val) : ''
                            }
                        }
                    }
                }
            });
        } else {
            charts[v.id] = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: [],
                    datasets: [
                        {
                            label: 'Mesure', data: [], borderColor: '#0ea5e9', backgroundColor: 'rgba(14, 165, 233, 0.12)',
                            borderWidth: 2, fill: true, tension: 0.4, pointRadius: 0, pointHitRadius: 10
                        },
                        {
                            label: 'Prédiction IA', data: [], borderColor: '#f97316',
                            borderWidth: 2, borderDash: [5, 5], tension: 0.4, pointRadius: 0
                        },
                        {
                            label: 'Alarme Haute', data: [], borderColor: '#ef4444',
                            borderWidth: 1, borderDash: [4, 4], pointRadius: 0
                        },
                        {
                            label: 'Alarme Basse', data: [], borderColor: '#a78bfa',
                            borderWidth: 1, borderDash: [4, 4], pointRadius: 0
                        }
                    ]
                },
                options: {
                    animation: false,
                    plugins: { legend: { labels: { usePointStyle: true, boxWidth: 8 } } },
                    scales: {
                        y: {
                            beginAtZero: false,
                            ticks: isInt ? { precision: 0 } : {}
                        }
                    }
                }
            });
        }

        updateChart(v.id);
        const interval = setInterval(() => updateChart(v.id), parseInt(v.frequence_ms));
        activeIntervals.push(interval);
    });
}

// Mise à jour des seuils analogiques
window.updateSeuils = async (variableId) => {
    const seuil_min = parseFloat(document.getElementById(`min-${variableId}`).value);
    const seuil_max = parseFloat(document.getElementById(`max-${variableId}`).value);

    if (isNaN(seuil_min) || isNaN(seuil_max)) return alert("Veuillez entrer des nombres valides.");

    const res = await fetch(`${API_URL}/variables/${variableId}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ seuil_min, seuil_max })
    });
    checkAuthError(res);

    if (res.ok) {
        variablesList[variableId].seuil_min = seuil_min;
        variablesList[variableId].seuil_max = seuil_max;
        updateChart(variableId);

        const btn = document.getElementById(`save-btn-${variableId}`);
        btn.classList.replace('btn-outline-info', 'btn-success');
        setTimeout(() => btn.classList.replace('btn-success', 'btn-outline-info'), 1000);
    }
};

// Suppression d'une variable
window.deleteVariable = async (variableId) => {
    if (!confirm(`Supprimer la variable "${variablesList[variableId].nom}" et son historique ?`)) return;

    const res = await fetch(`${API_URL}/variables/${variableId}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
    });
    checkAuthError(res);

    if (res.ok) {
        loadVariables();
    }
};

// Ouverture de la modale d'export pré-remplie pour ce graphique
window.openExportModal = (variableId) => {
    const v = variablesList[variableId];
    if (!v) return;

    document.getElementById('exportModalVarId').value = variableId;
    document.getElementById('exportModalVarName').textContent = v.nom;

    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const toLocalISO = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

    document.getElementById('exportStart').value = toLocalISO(oneHourAgo);
    document.getElementById('exportEnd').value = toLocalISO(now);

    if (!exportModalInstance) {
        exportModalInstance = new bootstrap.Modal(document.getElementById('exportModal'));
    }
    exportModalInstance.show();
};

// Téléchargement CSV
window.exportData = async () => {
    const variableId = document.getElementById('exportModalVarId').value;
    const varName = document.getElementById('exportModalVarName').textContent.replace(/\s+/g, '_');
    const start = document.getElementById('exportStart').value;
    const end = document.getElementById('exportEnd').value;

    if (!variableId || !start || !end) return alert("Veuillez choisir les dates de début et de fin.");

    const res = await fetch(`${API_URL}/export/${variableId}?dateDebut=${start}&dateFin=${end}`, { headers: getAuthHeaders() });
    checkAuthError(res);

    if (res.status === 404) {
        return alert("Aucune donnée enregistrée sur cette plage horaire.");
    }

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `export_${varName}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();

    if (exportModalInstance) exportModalInstance.hide();
};

async function updateChart(variableId) {
    try {
        const variable = variablesList[variableId];
        if (!variable || !charts[variableId]) return;

        const isBool = (variable.type_donnee === 'BOOL');

        if (isBool) {
            const resMesures = await fetch(`${API_URL}/mesures/${variableId}`, { headers: getAuthHeaders() });
            checkAuthError(resMesures);
            const mesures = await resMesures.json();

            if (mesures.length > 0) {
                const labels = mesures.map(m => new Date(m.horodatage).toLocaleTimeString());
                const dataBool = mesures.map(m => (m.valeur ? 1 : 0));

                charts[variableId].data.labels = labels;
                charts[variableId].data.datasets[0].data = dataBool;
                charts[variableId].update();

                const dernierEtat = dataBool[dataBool.length - 1];
                const alarmTarget = variable.seuil_max; // -1 = OFF, 0 = alarme sur 0, 1 = alarme sur 1
                const card = document.getElementById(`card-${variableId}`);

                if ((alarmTarget === 0 || alarmTarget === 1) && dernierEtat === alarmTarget) {
                    card.style.borderColor = '#ef4444';
                    card.style.boxShadow = '0 0 18px rgba(239, 68, 68, 0.55)';
                } else {
                    card.style.borderColor = '#334155';
                    card.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.25)';
                }
            }
            return;
        }

        // Pour UINT16, INT16, FLOAT32
        const [resMesures, resPreds] = await Promise.all([
            fetch(`${API_URL}/mesures/${variableId}`, { headers: getAuthHeaders() }),
            fetch(`${API_URL}/predictions/${variableId}`, { headers: getAuthHeaders() })
        ]);

        checkAuthError(resMesures); checkAuthError(resPreds);

        const mesures = await resMesures.json();
        const preds = await resPreds.json();
        const seuilMax = variable.seuil_max;
        const seuilMin = variable.seuil_min;

        if (mesures.length > 0) {
            const labels = mesures.map(m => new Date(m.horodatage).toLocaleTimeString());
            const dataReelle = mesures.map(m => m.valeur);
            const dataSeuilMax = mesures.map(() => seuilMax);
            const dataSeuilMin = mesures.map(() => seuilMin);

            const dataPreds = Array(mesures.length - 1).fill(null);
            dataPreds.push(mesures[mesures.length - 1].valeur);

            preds.forEach(p => {
                labels.push("Futur");
                dataPreds.push(p.valeur_predite);
                dataSeuilMax.push(seuilMax); dataSeuilMin.push(seuilMin);
            });

            charts[variableId].data.labels = labels;
            charts[variableId].data.datasets[0].data = dataReelle;
            charts[variableId].data.datasets[1].data = dataPreds;
            charts[variableId].data.datasets[2].data = dataSeuilMax;
            charts[variableId].data.datasets[3].data = dataSeuilMin;
            charts[variableId].update();

            const derniereValeur = dataReelle[dataReelle.length - 1];
            const card = document.getElementById(`card-${variableId}`);

            if (derniereValeur >= seuilMax || derniereValeur <= seuilMin) {
                card.style.borderColor = '#ef4444';
                card.style.boxShadow = '0 0 15px rgba(239, 68, 68, 0.45)';
            } else {
                card.style.borderColor = '#334155';
                card.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.25)';
            }
        }
    } catch (err) { }
}

if (localStorage.getItem('token')) {
    configureUI();
    loadVariables();
}
