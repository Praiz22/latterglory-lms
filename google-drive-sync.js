
/**
 * LATTER GLORY ACADEMY
 * GOOGLE DRIVE / GOOGLE SHEETS SYNC
 *
 * Connects to the existing classRecords storage system.
 * Sends one record per student per subject.
 * Does not replace or modify existing local storage.
 */

const LGAGoogleSync = (() => {

    // ==========================================
    // 1. GOOGLE APPS SCRIPT CONFIGURATION
    // ==========================================

    const SETTINGS = {
        endpoint: "https://script.google.com/macros/s/AKfycbz9MmBEKfQlsPYrd-4KJvCQ9UhA8vXYZHjh6fe_it0LKV1FOiplRXtBL_7J7Gc1TlOCww/exec",

        token: "1fa84d45-d40f-4f22-9878-99dc2001732c7c60efb9-0d4f-43a6-8ca9-f8e4bf55cd47",

        storageKey: "lga_result_records_v2",

        timeout: 45000
    };


    // ==========================================
    // 2. INTERFACE ELEMENTS
    // ==========================================

    const getButton = () =>
        document.getElementById("syncDriveBtn");

    const getStatus = () =>
        document.getElementById("driveSyncStatus");


    function setStatus(message, type = "normal") {

        const element = getStatus();

        if (!element) return;

        element.textContent = message;

        element.className = "drive-sync-status";

        if (type === "success") {
            element.classList.add("text-success");
        }

        if (type === "error") {
            element.classList.add("text-danger");
        }

        if (type === "loading") {
            element.classList.add("text-primary");
        }
    }


    function setButtonLoading(loading) {

        const button = getButton();

        if (!button) return;

        button.disabled = loading;

        button.innerHTML = loading
            ? '<i class="fas fa-spinner fa-spin me-1"></i> Syncing...'
            : '<i class="fab fa-google-drive me-1"></i> Sync to Google Drive';
    }


    // ==========================================
    // 3. READ LOCAL RESULT RECORDS
    // ==========================================

    function getSavedRecords() {

        try {

            const data = localStorage.getItem(SETTINGS.storageKey);

            if (!data) return [];

            const parsed = JSON.parse(data);

            return Object.values(parsed);

        } catch (error) {

            console.error("Could not read saved results:", error);

            throw new Error("Unable to read the saved results on this device.");
        }
    }


    // ==========================================
    // 4. DETERMINE ACADEMIC SESSION
    // ==========================================

    function getSession(term) {

        const match = String(term || "").match(/\d{4}\s*\/\s*\d{4}/);

        if (match) {
            return match[0].replace(/\s/g, "");
        }

        return CONFIG.session || "2026/2027";
    }


    // ==========================================
    // 5. CONVERT RESULTS INTO SHEET ROWS
    // ==========================================

    function prepareRecords() {

        const savedResults = getSavedRecords();

        const rows = [];

        savedResults.forEach(record => {

            if (!record || !record.reg || !record.name) {
                return;
            }

            const subjects = Array.isArray(record.subjects)
                ? record.subjects
                : [];

            const term = record.term || CONFIG.currentTerm;

            const session = getSession(term);

            subjects.forEach(subject => {

                if (!subject.name) return;

                const ca = Number(subject.ca) || 0;
                const exam = Number(subject.exam) || 0;

                const total = Number.isFinite(Number(subject.total))
                    ? Number(subject.total)
                    : ca + exam;

                let grade = subject.grade;

                if (!grade) {

                    if (total >= 75) grade = "A";
                    else if (total >= 65) grade = "B";
                    else if (total >= 50) grade = "C";
                    else if (total >= 40) grade = "D";
                    else grade = "F";
                }

                rows.push({

                    studentId: String(record.reg).trim(),

                    studentName: String(record.name).trim(),

                    className: app.normalizeClass(record.studentClass),

                    session: session,

                    term: term,

                    subject: String(subject.name).trim(),

                    ca: ca,

                    exam: exam,

                    total: total,

                    grade: grade,

                    updatedAt: record.updatedAt || new Date().toISOString()

                });

            });

        });

        return rows;
    }


    // ==========================================
    // 6. CREATE HIDDEN FORM FOR GOOGLE POST
    // ==========================================

    function createForm(payload) {

        const iframeName = "lgaGoogleSyncFrame";

        let iframe = document.getElementById(iframeName);

        if (!iframe) {

            iframe = document.createElement("iframe");

            iframe.id = iframeName;
            iframe.name = iframeName;

            iframe.style.display = "none";

            document.body.appendChild(iframe);
        }

        const form = document.createElement("form");

        form.method = "POST";

        form.action = SETTINGS.endpoint;

        form.target = iframeName;

        form.style.display = "none";

        const input = document.createElement("input");

        input.type = "hidden";

        input.name = "payload";

        input.value = JSON.stringify(payload);

        form.appendChild(input);

        document.body.appendChild(form);

        return {
            form,
            iframe
        };
    }


    // ==========================================
    // 7. MAIN SYNCHRONIZATION FUNCTION
    // ==========================================

    async function sync() {

        const button = getButton();

        if (button && button.disabled) return;

        if (!SETTINGS.endpoint || !SETTINGS.token) {

            alert("Google Sheets configuration is incomplete.");

            return;
        }

        let records;

        try {

            records = prepareRecords();

        } catch (error) {

            alert(error.message);

            return;
        }

        if (!records.length) {

            alert("No saved subject scores were found. Save some student results first.");

            return;
        }

        const confirmed = confirm(
            `You are about to synchronize ${records.length} subject records to the academy Google Sheet.\n\n` +
            `This includes saved results across all available terms on this device.\n\n` +
            `Continue?`
        );

        if (!confirmed) return;

        setButtonLoading(true);

        setStatus(
            `Preparing ${records.length} subject records...`,
            "loading"
        );

        const payload = {

            token: SETTINGS.token,

            records: records

        };

        const { form, iframe } = createForm(payload);

        let completed = false;

        let timeoutId;


        // ======================================
        // HANDLE GOOGLE APPS SCRIPT RESPONSE
        // ======================================

        function cleanup() {

            window.removeEventListener("message", messageHandler);

            if (timeoutId) clearTimeout(timeoutId);

            form.remove();

            setButtonLoading(false);
        }


        function messageHandler(event) {

            // Apps Script must send the documented response type.
            if (!event.data || event.data.type !== "LGA_SYNC_RESULT") {
                return;
            }

            if (completed) return;

            completed = true;

            cleanup();

            const result = event.data;

            if (result.success) {

                const message =
                    `Sync complete! ${result.received} records received. ` +
                    `${result.added} added, ${result.updated} updated.`;

                setStatus(message, "success");

                alert(
                    "GOOGLE SHEETS SYNC COMPLETED\n\n" +
                    `Records received: ${result.received}\n` +
                    `New records: ${result.added}\n` +
                    `Updated records: ${result.updated}`
                );

            } else {

                const errorMessage =
                    result.message || "Google Sheets synchronization failed.";

                setStatus(errorMessage, "error");

                alert(errorMessage);
            }
        }


        window.addEventListener("message", messageHandler);


        // ======================================
        // TIMEOUT PROTECTION
        // ======================================

        timeoutId = setTimeout(() => {

            if (completed) return;

            completed = true;

            cleanup();

            setStatus(
                "No confirmation received. Check your Apps Script deployment and try again.",
                "error"
            );

            alert(
                "The app did not receive a confirmation from Google Sheets.\n\n" +
                "Check that your Apps Script is deployed correctly and that its response sends LGA_SYNC_RESULT."
            );

        }, SETTINGS.timeout);


        // ======================================
        // SEND DATA
        // ======================================

        try {

            setStatus(
                `Sending ${records.length} records to Google Sheets...`,
                "loading"
            );

            form.submit();

        } catch (error) {

            if (!completed) {

                completed = true;

                cleanup();

                setStatus("Could not submit the sync request.", "error");

                console.error("Google sync error:", error);

                alert("Unable to connect to Google Sheets.");
            }
        }

    }


    // ==========================================
    // 8. CONNECT BUTTON
    // ==========================================

    function init() {

        const button = getButton();

        if (!button) {

            console.warn(
                "[LGA SYNC] Sync button not found. Add id='syncDriveBtn' to your HTML."
            );

            return;
        }

        button.addEventListener("click", sync);

        setStatus("Google Sheets connection ready.");

        console.log("[LGA SYNC] Google Sheets integration initialized.");
    }


    return {
        init,
        sync,
        prepareRecords
    };

})();


// ==============================================
// 9. START GOOGLE SYNC AFTER PAGE LOAD
// ==============================================

document.addEventListener("DOMContentLoaded", () => {

    LGAGoogleSync.init();

});
