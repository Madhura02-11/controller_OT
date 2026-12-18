
let controllerUrl = "";
let connected = false;
let pollTimer = null;

const $ = id => document.getElementById(id);

//get the ESP32 IP address and port enter on the website 
function getUrl() {
    const ip = $("ip").value.trim();
    const port = $("port").value.trim();

    if (!ip || !port) {
        throw Error("Enter IP address and port");
    }

    if (
        !/^[a-zA-Z0-9.-]+$/.test(ip) ||
        !/^[0-9]+$/.test(port) ||
        +port < 1 ||
        +port > 65535
    ) {
        throw Error("Invalid IP/host or port");
    }

    return `http://${ip}:${port}`;
}

// GET API request
//Sends a GET request to the ESP32 and receives data 
async function apiFetch(path) {
    const r = await fetch(controllerUrl + path);

    if (!r.ok) {
        throw Error(`HTTP ${r.status} on ${path}`);
    }

    return r.json();
}

// POST API request
//sends command to turn ON/OFF the light 
async function apiPost(path, body = {}) {
    const r = await fetch(controllerUrl + path, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
    });

    let data = {};

    try {
        data = await r.json();
    } catch {}

    if (!r.ok) {
        throw Error(data.error || `HTTP ${r.status} on ${path}`);
    }

    return data;
}

//A common API helper that selects GET or POST based on the method 
async function api(path, method = "GET", data = null) {
    return method === "GET"
        ? apiFetch(path)
        : apiPost(path, data);
}

//Update the website connection status 
function setConnection(ok, msg) {
    connected = ok;

    $("connectionStatus").textContent = msg;
    $("connectionStatus").className =
        "status " + (ok ? "good" : "bad");
}

//Connects the website to the ESP32 Controller 
async function connectController() {
    try {
        controllerUrl = getUrl();

        setConnection(false, "Connecting…");

        await loadDashboard();

        setConnection(true, "Connected: " + controllerUrl);

        if (pollTimer) clearInterval(pollTimer);

        pollTimer = setInterval(() => {
            if (connected) refreshActiveView();
        }, 5000);

    } catch (e) {
        setConnection(false, "Connection failed: " + e.message);
    }
}

//Check whether the website is connected before sending a commands 
function requireConnection() {
    if (!connected) {
        throw Error("Connect to the controller first");
    }
}

//Display the temporary notification on the website 
function toast(msg, error = false) {
    const el = $("toast");

    el.textContent = msg;
    el.className = "show " + (error ? "error" : "");

    setTimeout(() => el.className = "", 3000);
}

// LIGHT CONTROL

//Display the status of all 8 lights 
//Creates individual light cards with ON\OFF buttons 
function renderLights(data) {
    const c = $("lightsContainer");
    c.innerHTML = "";

    for (let i = 1; i <= 8; i++) {
        const state = !!data[`light${i}`];

        const card = document.createElement("div");
        card.className = "card";

        card.innerHTML = `
            <h3>Light ${i}</h3>
            <p class="${state ? 'good' : 'muted'}">
                ${state ? 'ON' : 'OFF'}
            </p>
        `;

        const b = document.createElement("button");

        b.className = state ? "off" : "on";
        b.textContent = state ? "TURN OFF" : "TURN ON";

        b.onclick = () => controlLight(i, !state);

        card.append(b);
        c.append(card);
    }
}

//Fetches the latest light status from the ESP32
async function loadLights() {
    const d = await apiFetch("/api/lights");
    renderLights(d);
    return d;
}

//Controls one individual light 
async function controlLight(id, state) {
    try {
        requireConnection();

        await apiPost("/api/light", {
            id,
            state
        });

        await loadLights();

        toast(`Light ${id} ${state ? 'ON' : 'OFF'}`);

    } catch (e) {
        toast(e.message, true);
    }
}

//Controls all 8 lights together 
async function controlAll(state) {
    try {
        requireConnection();

        await apiPost("/api/lights/all", {
            state
        });

        await loadLights();

        toast(state ? "All lights ON" : "All lights OFF");

    } catch (e) {
        toast(e.message, true);
    }
}

// GAS MONITORING

//gets gas monitoring information from the ESP32 and displays the status of different gas zones 
async function loadGas() {
    const d = await apiFetch("/api/gas");
    const c = $("gasContainer");

    c.innerHTML = "";

    (d.gas || []).forEach(g => {
        const x = document.createElement("div");

        x.className = "card";

        x.innerHTML = `
            <b>Gas zone ${g.id}</b>
            <p class="${g.full ? 'bad' : 'good'}">
                ${g.status || (g.full ? 'FULL' : 'EMPTY')}
            </p>
        `;

        c.append(x);
    });
}

// PRESSURE MONITORING

//Reads the differential pressure from the ESP32 and displays :
/* Pressure in pascal 
   Pressure range 
   Calibration slope 
   calibration offset 
*/
async function loadPressure() {
    const d = await apiFetch("/api/pressure");

    $("pressureCards").innerHTML = `
        <strong>${Number(d.pressure_pa).toFixed(2)} Pa</strong>
        <p class="muted">Range ±${d.range_pa} Pa</p>
        <p class="muted">
            Slope: ${d.slope} · Offset: ${d.offset}
        </p>
    `;

    return d;
}

// SAFETY STATUS

//this function helps the website display whether the system is safe for fumigation 
async function loadSafetyStatus() {
    const d = await apiFetch("/api/safety");

    $("safetyStatus").textContent = d.safety_status;

    $("safetyStatus").className =
        "metric " + (d.safety_status === "SAFE" ? "good" : "bad");

    $("safetyDetails").innerHTML = `
        Occupancy: <b>${d.ot_occupied ? 'OCCUPIED' : 'VACANT'}</b><br>
        LD2410: <b>${d.ld2410_online ? 'Online' : 'Offline'}</b><br>
        Emergency stop: <b>${d.emergency_stop ? 'PRESSED' : 'Normal'}</b><br>
        Can fumigate: <b>${d.can_fumigate ? 'Yes' : 'No'}</b>
    `;
}

// SECOND ESP32

//retrieves the second ESP32's information 
async function loadSecondESP() {
    const d = await apiFetch("/api/status");
    const n = d.second_esp || {};

    $("secondEspCards").innerHTML = `
        <div class="card">
            <b>Connection</b>
            <p class="${n.online ? 'good' : 'bad'}">
                ${n.online ? 'Online' : 'Offline'}
            </p>
        </div>

        <div class="card">
            <b>Temperature</b>
            <p>${Number(n.temperature || 0).toFixed(1)} °C</p>
            <small>Setpoint: ${n.temperature_setpoint ?? '—'} °C</small>
        </div>

        <div class="card">
            <b>Humidity</b>
            <p>${Number(n.humidity || 0).toFixed(1)} %</p>
            <small>Setpoint: ${n.humidity_setpoint ?? '—'} %</small>
        </div>

        <div class="card">
            <b>IP address</b>
            <p>${n.ip || 'Not registered'}</p>
        </div>
    `;

    if (
        document.activeElement !== $("tempSetpointInput") &&
        n.temperature_setpoint != null
    ) {
        $("tempSetpointInput").value = n.temperature_setpoint;
    }

    if (
        document.activeElement !== $("humiditySetpointInput") &&
        n.humidity_setpoint != null
    ) {
        $("humiditySetpointInput").value = n.humidity_setpoint;
    }
}

//Sends the desired temperature value to the controller 
async function setTemperatureSetpoint() {
    try {
        requireConnection();

        const value = parseFloat($("tempSetpointInput").value);

        if (!Number.isFinite(value) || value < -40 || value > 125) {
            throw Error("Temperature must be between -40 and 125 °C");
        }

        await apiPost("/api/temperature/setpoint", { value });

        $("setpointStatus").textContent =
            `Temperature setpoint sent: ${value} °C`;

        await loadSecondESP();

        toast("Temperature updated");

    } catch (e) {
        $("setpointStatus").textContent = e.message;
        toast(e.message, true);
    }
}

//sets the desired humidity vaue to the controller 
async function setHumiditySetpoint() {
    try {
        requireConnection();

        const value = parseFloat($("humiditySetpointInput").value);

        if (!Number.isFinite(value) || value < 0 || value > 100) {
            throw Error("Humidity must be between 0 and 100%");
        }

        await apiPost("/api/humidity/setpoint", { value });

        $("setpointStatus").textContent =
            `Humidity setpoint sent: ${value}%`;

        await loadSecondESP();

        toast("Humidity updated");

    } catch (e) {
        $("setpointStatus").textContent = e.message;
        toast(e.message, true);
    }
}

// FUMIGATION

//gets the current fumigation status and remaining time 
async function loadFumigationStatus() {
    const d = await apiFetch("/api/fumigation/status");

    $("fumStatus").textContent = d.message;
    $("fumTimer").textContent = formatTime(d.remaining);
}

//Coverts seconds into minutes and seconds for display
function formatTime(sec) {
    sec = Math.max(0, Number(sec) || 0);

    return `${String(Math.floor(sec / 60)).padStart(2, '0')}:` +
           `${String(sec % 60).padStart(2, '0')}`;
}

//A common function used to perform fumigation actions 
async function fumAction(path, label) {
    try {
        requireConnection();

        await apiPost(path, {});

        toast(label);

        await loadFumigationStatus();
        await loadSafetyStatus();

    } catch (e) {
        toast(e.message, true);
    }
}

//Request a new Fumigation Operation 
function fumigationRequest() {
    return fumAction(
        "/api/fumigation/request",
        "Fumigation requested"
    );
}

//Confirm the fumigation request 
function fumigationConfirm() {
    return fumAction(
        "/api/fumigation/confirm",
        "Fumigation confirmed"
    );
}

//Sends a command to stop fumigation 
function fumigationStop() {
    return fumAction(
        "/api/fumigation/stop",
        "Fumigation stop requested"
    );
}

//Cancel the pending fumigation request 
function fumigationCancel() {
    return fumAction(
        "/api/fumigation/cancel",
        "Fumigation cancelled"
    );
}

//Acknowledge the fumigation completion or status 
function fumigationAcknowledge() {
    return fumAction(
        "/api/fumigation/acknowledge",
        "Completion acknowledged"
    );
}

// FUMIGATION SETTINGS

//Retrives the configured fumigation delay and runtime and fills the settings inputs 
async function loadFumigationSettings() {
    const d = await apiFetch("/api/fumigation/settings");

    $("fumDelay").value = d.delay ?? 0;
    $("fumRun").value = d.runtime ?? 0;
}

//Saves the fumigation delay and runtime entered by the user 
async function saveFumigationSettings() {
    try {
        const delay = parseInt($("fumDelay").value);
        const runtime = parseInt($("fumRun").value);

        if (
            !Number.isInteger(delay) ||
            !Number.isInteger(runtime) ||
            delay < 0 ||
            runtime < 1
        ) {
            throw Error("Enter valid delay and runtime");
        }

        await apiPost("/api/fumigation/settings", {
            delay,
            runtime
        });

        toast("Fumigation settings saved");

    } catch (e) {
        toast(e.message, true);
    }
}

// PRESSURE CALIBRATION

/*Fills the V0 and V1 calibration input using an estimated voltage calculated 
from the current pressure , slope and offset */
async function readCalibrationPoint(point) {
    try {
        const d = await loadPressure();

        const pa = Number(d.pressure_pa);
        const slope = Number(d.slope) || 0.025;
        const offset = Number(d.offset) || -62.5;

        const mv = (pa - offset) / slope;

        if (point === "v0") {
            $("calV0").value = mv.toFixed(1);
            $("calP0").value = 0;
        } else {
            $("calV1").value = mv.toFixed(1);
        }

        $("calStatus").textContent =
            `Read ${point.toUpperCase()}: ${mv.toFixed(1)} mV`;

    } catch (e) {
        $("calStatus").textContent = e.message;
    }
}

//sends the four calibration values entered by the user to the controller 
async function applyCalibration() {
    try {
        const v0 = +$("calV0").value;
        const p0 = +$("calP0").value;
        const v1 = +$("calV1").value;
        const p1 = +$("calP1").value;

        if (
            ![v0, p0, v1, p1].every(Number.isFinite) ||
            v0 === v1
        ) {
            throw Error("Enter valid values; V0 and V1 must differ");
        }

        const d = await apiPost("/api/pressure/calibrate", {
            v0_mv: v0,
            p0_pa: p0,
            v1_mv: v1,
            p1_pa: p1
        });

        $("calStatus").textContent =
            `Calibration applied. Slope: ${d.slope}`;

        await loadPressure();

    } catch (e) {
        $("calStatus").textContent = e.message;
    }
}

//Asks the user for confirmation and sends default calibration values to the controller 
async function resetCalibration() {
    if (!confirm("Reset pressure calibration to defaults?")) return;

    try {
        await apiPost("/api/pressure/calibrate", {
            v0_mv: 0,
            p0_pa: -62.5,
            v1_mv: 2500,
            p1_pa: 0
        });

        $("calStatus").textContent = "Calibration reset";

        await loadPressure();

    } catch (e) {
        $("calStatus").textContent = e.message;
    }
}

// NIGHT MODE

//Check whether the night mode is currently ON or OFF 
async function loadNightModeState() {
    const d = await apiFetch("/api/status");

    const active = !!(d.local && d.local.night_mode);

    $("nightStatus").textContent =
        active ? "Night mode ON" : "Night mode OFF";

    return active;
}

//Changes the current night mode state 
async function toggleNightMode() {
    try {
        const active = await loadNightModeState();

        const d = await apiPost("/api/night", {
            state: !active
        });

        $("nightStatus").textContent =
            d.state ? "Night mode ON" : "Night mode OFF";

        toast("Night mode updated");

    } catch (e) {
        toast(e.message, true);
    }
}

// SYSTEM STATUS

//Display the controller system information 
async function loadSystem() {
    const d = await apiFetch("/api/system");

    $("systemStatus").innerHTML = `
        Free heap: ${d.heap} bytes<br>
        CPU: ${d.cpu_freq} MHz<br>
        Uptime: ${formatTime(d.uptime)}<br>
        Wi-Fi mode: ${d.wifi_mode}<br>
        Registered devices: ${d.registered_devices}/${d.max_devices}
    `;

    await loadNightModeState();
}

// NETWORK AND DEVICES
//Retrives network onformation from the ESP32 and displays it on the website  
async function loadNetwork() {
    const d = await apiFetch("/api/network");

    $("networkInfo").textContent =
        JSON.stringify(d, null, 2);
}

//Retrives the registered devices connected to the controller 
async function loadDevices() {
    const d = await apiFetch("/api/devices");

    $("deviceInfo").textContent =
        JSON.stringify(d, null, 2);
}

// DASHBOARD LOADING

//Loads all the main dashboard information together 
async function loadDashboard() {
    await Promise.all([
        loadLights(),
        loadGas(),
        loadPressure(),
        loadSafetyStatus(),
        loadSecondESP()
    ]);

    $("lastUpdated").textContent =
        "Last refreshed: " + new Date().toLocaleTimeString();
}

// AUTO REFRESH

//Refreshes only the currently selected website tab
async function refreshActiveView() {
    try {
        const id = document.querySelector(".view.active")?.id;

        if (id === "dashboard") {
            await loadDashboard();
        }

        if (id === "fumigation") {
            await loadFumigationStatus();
            await loadSafetyStatus();
        }

        if (id === "utility") {
            await loadPressure();
            await loadSystem();
        }

        if (id === "network") {
            await loadNetwork();
            await loadDevices();
        }

    } catch (e) {
        setConnection(false, "Connection lost: " + e.message);
    }
}

// TAB NAVIGATION

//Switches between the four website sections 
document.querySelectorAll(".tab").forEach(b => {
    b.addEventListener("click", () => {

        document.querySelectorAll(".tab, .view").forEach(x => {
            x.classList.remove("active");
        });

        b.classList.add("active");

        $(b.dataset.tab).classList.add("active");

        if (connected) {
            refreshActiveView();
        }
    });
});
