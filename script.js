/**
 * LATTER GLORY ACADEMY RESULT SYSTEM
 * Complete Production Script:
 * - Two-Phase Class Grading ("Save for processing" -> "Process Class Results")
 * - True Per-Subject & Overall Class Positions (only unlocked after full class processing)
 * - Subject Class Averages & Grade Distributions (A-F) on Report Cards & Dashboard
 * - Management Analytics Payload synced to Google Sheets (`LGA_Management_Analytics`)
 * - Principal Approval Lock & End-of-Session Class Promotion Exporter
 */

// 1. CONFIGURATION
const CONFIG = {
    adminKey: "latter25",
    resumptionDate: "2027-01-04",
    currentTerm: "1st Term 2026/2027",
    maxSubjects: 18,
    classes: ["JSS 1", "JSS 2", "JSS 3", "SSS 1", "SSS 2", "SSS 3"],
    driveScriptUrl: "https://script.google.com/macros/s/AKfycbz9MmBEKfQlsPYrd-4KJvCQ9UhA8vXYZHjh6fe_it0LKV1FOiplRXtBL_7J7Gc1TlOCww/exec",
    driveSyncToken: "1fa84d45-d40f-4f22-9878-99dc2001732c7c60efb9-0d4f-43a6-8ca9-f8e4bf55cd47",
    apiUrl: "",
    sampleSubjects: [
        "English Language", "Mathematics", "Citizenship", "P.V.S", "B.S.T",
        "History", "Yoruba", "CRS", "C.C.A", "Chemistry", "Biology",
        "Physics", "Business-Studies", "Geography", "Digital Technology",
        "Literature", "Government", "Civic Education", "Agric"
    ],

    activeStaff: "",

    getSession() {
        const match = String(this.currentTerm || "").match(/\d{4}\s*\/\s*\d{4}/);
        return match ? match[0].replace(/\s+/g, "") : "2026/2027";
    },

    applySessionConfig({ session, termLabel, resumptionDateIso, staffName } = {}) {
        const cleanSession = String(session || this.getSession() || "2026/2027").trim();
        const cleanTermLabel = String(termLabel || "1st Term").trim();
        this.currentTerm = `${cleanTermLabel} ${cleanSession}`.trim();

        if (resumptionDateIso) {
            this.resumptionDate = String(resumptionDateIso).trim();
        }
        if (typeof staffName === "string") {
            this.activeStaff = staffName.trim();
        }

        const termChip = document.getElementById("termChip");
        if (termChip) {
            termChip.textContent = this.currentTerm;
        }

        app.setResumptionDate();

        const staffInput = document.getElementById("recordedByInput");
        if (staffInput && this.activeStaff) {
            staffInput.value = this.activeStaff;
        }

        if (typeof classRecords !== "undefined") {
            classRecords.saveWorkspaceMeta({
                activeSession: cleanSession,
                activeTermLabel: cleanTermLabel,
                activeTerm: this.currentTerm,
                activeResumptionDate: this.resumptionDate,
                activeStaff: this.activeStaff
            });
            if (app.selectedClass) {
                classRecords.renderRoster();
                classRecords.renderBulkGrid();
                classRecords.updateDashboard();
                classRecords.syncProcessingUI();
                scoreManager.refreshSubjectPositions();
            }
        }
    }
};

function formatOrdinal(num) {
    const n = Number(num);
    if (!Number.isInteger(n) || n <= 0) return "—";
    const mod100 = n % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
    switch (n % 10) {
        case 1: return `${n}st`;
        case 2: return `${n}nd`;
        case 3: return `${n}rd`;
        default: return `${n}th`;
    }
}

// 2. APP CONTROLLER
const app = {
    studentsDB: [],
    selectedClass: null,
    _listenersBound: false,
    _classModalBound: false,

    init: async () => {
        app.setResumptionDate();
        const termChip = document.getElementById("termChip");
        if (termChip) termChip.textContent = CONFIG.currentTerm;

        app.setupEventListeners();
        scoreManager.init();
        app.populateCommentDropdowns();
        classRecords.restoreWorkspaceBadges();

        const classSelect = document.getElementById("classSelectInput");
        const loadBtn = document.getElementById("loadClassBtn");
        if (classSelect) classSelect.innerHTML = '<option value="">-- Loading Classes... --</option>';
        if (loadBtn) loadBtn.disabled = true;

        try {
            const response = await fetch("students.json", { cache: "no-store" });
            if (response.ok) {
                const data = await response.json();
                app.studentsDB = Array.isArray(data) ? data : [];
                console.log(`[DB] Loaded ${app.studentsDB.length} student(s) from students.json.`);
            } else {
                console.warn(`[DB] students.json returned HTTP ${response.status}. Manual entry remains available.`);
            }
        } catch (err) {
            console.warn("[DB] Could not load students.json (manual entry remains available):", err);
        }

        try {
            const savedMeta = JSON.parse(localStorage.getItem("lga_workspace_meta_v2") || "{}");
            if (savedMeta.activeTerm || savedMeta.activeResumptionDate || savedMeta.activeStaff) {
                const sess = savedMeta.activeSession || CONFIG.getSession();
                const termLbl = savedMeta.activeTermLabel || String(savedMeta.activeTerm || CONFIG.currentTerm).replace(sess, "").trim() || "1st Term";
                CONFIG.applySessionConfig({
                    session: sess,
                    termLabel: termLbl,
                    resumptionDateIso: savedMeta.activeResumptionDate || CONFIG.resumptionDate,
                    staffName: savedMeta.activeStaff || ""
                });
            }
        } catch (_) {}

        app.populateClassSelectModal();
        app.setupSessionModalEvents();

        const tbody = document.getElementById("subjectsBody");
        if (tbody && tbody.children.length === 0) {
            scoreManager.addSubject("English Language");
            scoreManager.addSubject("Mathematics");
        }

        driveSync.checkConnectionStatus();
    },

    verifyAdmin: (e) => {
        if (e && typeof e.preventDefault === "function") e.preventDefault();
        const input = document.getElementById("adminKeyInput");
        const key = input ? input.value.trim() : "";

        if (key === CONFIG.adminKey) {
            document.getElementById("authModal")?.classList.add("d-none");
            app.openSessionConfigModal();
        } else {
            const err = document.getElementById("authError");
            if (err) {
                err.classList.remove("d-none");
                clearTimeout(app._authErrorTimer);
                app._authErrorTimer = setTimeout(() => err.classList.add("d-none"), 3000);
            }
        }
    },

    updateSessionPreview: () => {
        const sess = (document.getElementById("modalSessionInput")?.value || "").trim() || CONFIG.getSession();
        const termLbl = (document.getElementById("modalTermSelect")?.value || "1st Term").trim();
        const dateIso = document.getElementById("modalResumptionDateInput")?.value || CONFIG.resumptionDate;
        const staff = (document.getElementById("modalStaffNameInput")?.value || "").trim();

        const previewText = document.getElementById("sessionPreviewText");
        const previewDate = document.getElementById("sessionPreviewDate");
        const box = document.getElementById("sessionLivePreview");

        const parsed = new Date(dateIso);
        const formattedDate = Number.isNaN(parsed.getTime())
            ? dateIso
            : parsed.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

        if (previewText) {
            previewText.textContent = staff
                ? `${termLbl} · ${sess}  (${staff})`
                : `${termLbl} · ${sess}`;
        }
        if (previewDate) {
            previewDate.textContent = `Resumes: ${formattedDate}`;
        }
        if (box) {
            box.classList.remove("is-pop");
            void box.offsetWidth;
            box.classList.add("is-pop");
        }
    },

    openSessionConfigModal: () => {
        app.setupSessionModalEvents();
        const sessInput = document.getElementById("modalSessionInput");
        const termSelect = document.getElementById("modalTermSelect");
        const dateInput = document.getElementById("modalResumptionDateInput");
        const staffInput = document.getElementById("modalStaffNameInput");

        const currentSess = CONFIG.getSession();
        const currentTermLbl = String(CONFIG.currentTerm || "1st Term").replace(currentSess, "").trim() || "1st Term";

        if (sessInput) sessInput.value = currentSess;
        if (termSelect) {
            const matchOpt = [...termSelect.options].find(o => o.value === currentTermLbl);
            termSelect.value = matchOpt ? matchOpt.value : "1st Term";
        }
        if (dateInput) dateInput.value = CONFIG.resumptionDate || "2027-01-04";
        if (staffInput) staffInput.value = CONFIG.activeStaff || document.getElementById("recordedByInput")?.value || "";

        app.updateSessionPreview();
        document.getElementById("sessionConfigModal")?.classList.remove("d-none");
    },

    setupSessionModalEvents: () => {
        if (app._sessionModalBound) return;
        app._sessionModalBound = true;

        ["modalSessionInput", "modalTermSelect", "modalResumptionDateInput", "modalStaffNameInput"].forEach(id => {
            const el = document.getElementById(id);
            el?.addEventListener("input", app.updateSessionPreview);
            el?.addEventListener("change", app.updateSessionPreview);
        });

        document.getElementById("continueToClassBtn")?.addEventListener("click", () => {
            const sessionVal = (document.getElementById("modalSessionInput")?.value || "").trim();
            const termVal = (document.getElementById("modalTermSelect")?.value || "1st Term").trim();
            const dateVal = document.getElementById("modalResumptionDateInput")?.value || CONFIG.resumptionDate;
            const staffVal = (document.getElementById("modalStaffNameInput")?.value || "").trim();

            if (!sessionVal) {
                alert("Please enter an academic session (e.g. 2026/2027).");
                return;
            }

            CONFIG.applySessionConfig({
                session: sessionVal,
                termLabel: termVal,
                resumptionDateIso: dateVal,
                staffName: staffVal
            });

            document.getElementById("sessionConfigModal")?.classList.add("d-none");
            document.getElementById("classSelectModal")?.classList.remove("d-none");
            app.setupClassModalEvents();
        });

        document.getElementById("editSessionBtn")?.addEventListener("click", () => {
            app.openSessionConfigModal();
        });
    },

    normalizeClass: (value = "") => String(value || "").toUpperCase().replace(/\s+/g, ""),

    formatClass: (value = "") => {
        const normalized = app.normalizeClass(value);
        const match = normalized.match(/^(JSS|SSS)([1-3])$/);
        return match ? `${match[1]} ${match[2]}` : String(value || "").trim();
    },

    populateClassSelectModal: () => {
        const classSelect = document.getElementById("classSelectInput");
        const loadBtn = document.getElementById("loadClassBtn");
        if (!classSelect) return;

        const order = { JSS1: 1, JSS2: 2, JSS3: 3, SSS1: 4, SSS2: 5, SSS3: 6 };
        const classes = [...new Set([
            ...CONFIG.classes.map(app.normalizeClass),
            ...app.studentsDB.map(student => app.normalizeClass(student.class))
        ].filter(Boolean))].sort((a, b) => (order[a] || 99) - (order[b] || 99));

        classSelect.innerHTML = '<option value="">-- Select Class --</option>';
        classes.forEach(clsCode => {
            classSelect.add(new Option(app.formatClass(clsCode), clsCode));
        });

        if (loadBtn) {
            loadBtn.disabled = !classSelect.value;
        }
    },

    setupClassModalEvents: () => {
        if (app._classModalBound) return;
        app._classModalBound = true;

        const classSelect = document.getElementById("classSelectInput");
        const loadBtn = document.getElementById("loadClassBtn");
        const changeBtn = document.getElementById("changeClassBtn");

        classSelect?.addEventListener("change", () => {
            if (loadBtn) loadBtn.disabled = classSelect.value === "";
        });

        loadBtn?.addEventListener("click", app.loadClassData);

        changeBtn?.addEventListener("click", () => {
            const modal = document.getElementById("classSelectModal");
            const select = document.getElementById("classSelectInput");
            if (select && app.selectedClass) {
                select.value = app.selectedClass;
                if (loadBtn) loadBtn.disabled = !select.value;
            }
            modal?.classList.remove("d-none");
        });
    },

    loadClassData: () => {
        const select = document.getElementById("classSelectInput");
        const selected = select ? select.value : "";
        if (!selected) return;

        app.selectedClass = app.normalizeClass(selected);
        const classInput = document.getElementById("studentClass");
        if (classInput) classInput.value = app.formatClass(app.selectedClass);

        document.getElementById("classSelectModal")?.classList.add("d-none");
        document.getElementById("mainContent")?.classList.remove("d-none");

        app.populateRegNumberDropdown(app.selectedClass);
        classRecords.renderRoster();
        classRecords.populateBulkSubjects();
        classRecords.renderBulkGrid();
        classRecords.updateDashboard();
        classRecords.restoreWorkspaceBadges();
        classRecords.syncProcessingUI();
        scoreManager.refreshSubjectPositions();
    },

    populateRegNumberDropdown: (className) => {
        const regSelect = document.getElementById("regNumberSelect");
        if (!regSelect) return;

        const targetClass = app.normalizeClass(className);
        const filtered = app.studentsDB
            .filter(student => app.normalizeClass(student.class) === targetClass)
            .sort((a, b) => String(a.regNumber || "").localeCompare(String(b.regNumber || "")));

        regSelect.innerHTML = '<option value="">Select Student...</option>';
        filtered.forEach(student => {
            const option = document.createElement("option");
            option.value = student.regNumber;
            option.textContent = `${student.regNumber} — ${student.name}`;
            regSelect.appendChild(option);
        });

        regSelect.appendChild(new Option(
            filtered.length ? "＋ Enter student manually" : "No roster uploaded — enter student manually",
            "new_entry"
        ));

        regSelect.disabled = false;
        regSelect.value = "";
        app.clearStudentData();
        app.setManualMode(false);
    },

    handleRegNumberChange: (event) => {
        const value = event?.target ? event.target.value : "";
        if (value === "new_entry") {
            app.clearStudentData();
            app.setManualMode(true);
            return;
        }
        if (!value) {
            app.clearStudentData();
            app.setManualMode(false);
            return;
        }

        const student = app.studentsDB.find(
            item => String(item.regNumber || "").toUpperCase() === String(value).toUpperCase()
        );
        if (student) {
            app.fillStudentData(student);
            app.setManualMode(false);
            if (typeof classRecords !== "undefined") {
                classRecords.restoreSavedResult(student.regNumber);
                classRecords.restoreDraft(student.regNumber);
            }
            scoreManager.refreshSubjectPositions();
        }
    },

    setManualMode: (enabled) => {
        const manualInput = document.getElementById("manualRegNumber");
        const nameInput = document.getElementById("studentName");
        const genderSelect = document.getElementById("studentGender");
        const yearJoinedInput = document.getElementById("studentYearJoined");

        if (manualInput) {
            manualInput.classList.toggle("d-none", !enabled);
            if (!enabled) manualInput.value = "";
        }
        if (nameInput) nameInput.readOnly = !enabled;
        if (genderSelect) genderSelect.disabled = !enabled;
        if (yearJoinedInput) yearJoinedInput.readOnly = !enabled;
    },

    getRegNumber: () => {
        const regSelect = document.getElementById("regNumberSelect");
        if (!regSelect) return "";
        if (regSelect.value === "new_entry") {
            return (document.getElementById("manualRegNumber")?.value || "").trim();
        }
        return regSelect.value.trim();
    },

    extractYearJoined: (student = {}) => {
        const rawYear = student.yearJoined ?? student.year_joined ?? student.joinedYear ?? student.admissionYear ?? "";
        return rawYear !== null && rawYear !== undefined ? String(rawYear).trim() : "";
    },

    fillStudentData: (student) => {
        const classEl = document.getElementById("studentClass");
        const nameEl = document.getElementById("studentName");
        const genderEl = document.getElementById("studentGender");
        const yearJoinedEl = document.getElementById("studentYearJoined");
        const photoEl = document.getElementById("photoPreview");
        const subjectsBody = document.getElementById("subjectsBody");

        if (classEl) classEl.value = app.formatClass(student.class);
        if (nameEl) nameEl.value = student.name || "";
        if (genderEl) genderEl.value = student.gender || "";
        if (yearJoinedEl) yearJoinedEl.value = app.extractYearJoined(student);
        if (photoEl) {
            photoEl.src = student.photo
                ? `student_images/${encodeURIComponent(student.photo).replace(/%2F/g, "/")}`
                : "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
        }
        if (subjectsBody) {
            subjectsBody.innerHTML = "";
            scoreManager.addSubject("English Language");
            scoreManager.addSubject("Mathematics");
        }
    },

    clearStudentData: () => {
        const nameEl = document.getElementById("studentName");
        const genderEl = document.getElementById("studentGender");
        const yearJoinedEl = document.getElementById("studentYearJoined");
        const classEl = document.getElementById("studentClass");
        const photoEl = document.getElementById("photoPreview");
        const subjectsBody = document.getElementById("subjectsBody");
        const previewEl = document.getElementById("reportPreview");

        const recByEl = document.getElementById("recordedByInput");
        if (recByEl && CONFIG.activeStaff) recByEl.value = CONFIG.activeStaff;
        if (nameEl) nameEl.value = "";
        if (genderEl) genderEl.value = "";
        if (yearJoinedEl) yearJoinedEl.value = "";
        if (classEl) classEl.value = app.formatClass(app.selectedClass || "");
        if (photoEl) photoEl.src = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
        if (subjectsBody) {
            subjectsBody.innerHTML = "";
            scoreManager.addSubject("English Language");
            scoreManager.addSubject("Mathematics");
        }
        if (previewEl) previewEl.classList.add("d-none");
    },

    setResumptionDate: () => {
        const target = document.getElementById("resumptionDateValue");
        if (!target) return;
        const parsed = new Date(CONFIG.resumptionDate);
        target.textContent = Number.isNaN(parsed.getTime())
            ? CONFIG.resumptionDate
            : parsed.toLocaleDateString("en-US", {
                weekday: "long", year: "numeric", month: "long", day: "numeric"
            });
    },

    populateCommentDropdowns: () => {
        const teachers = document.getElementById("classTeacherComment");
        const principals = document.getElementById("principalComment");
        if (!teachers || !principals) return;

        const tOptions = [
            "Excellent result. Keep it up!",
            "Good performance. Room for improvement.",
            "He is a good boy but plays too much.",
            "She is a good girl but plays too much.",
            "Needs to sit up and focus.",
            "An obedient student, with satisfactory results."
        ];
        const pOptions = [
            "Outstanding performance. Promoted to next class.",
            "Promoted to next class.",
            "Advised to repeat the class.",
            "Good result.",
            "Fair result.",
            "Poor Performance.",
            "Satisfactory performance."
        ];

        teachers.innerHTML = "";
        principals.innerHTML = "";
        tOptions.forEach(opt => teachers.add(new Option(opt, opt)));
        pOptions.forEach(opt => principals.add(new Option(opt, opt)));
    },

    setupEventListeners: () => {
        if (app._listenersBound) return;
        app._listenersBound = true;

        const authForm = document.getElementById("adminAuthForm");
        const adminBtn = document.getElementById("adminBtn");
        const adminInput = document.getElementById("adminKeyInput");

        if (authForm) {
            authForm.addEventListener("submit", app.verifyAdmin);
        } else {
            adminBtn?.addEventListener("click", app.verifyAdmin);
            adminInput?.addEventListener("keydown", (e) => {
                if (e.key === "Enter") app.verifyAdmin(e);
            });
        }

        document.getElementById("healthStatusPill")?.addEventListener("click", () => {
            driveSync.checkConnectionStatus(true);
        });
        document.getElementById("regNumberSelect")?.addEventListener("change", app.handleRegNumberChange);

        document.getElementById("studentPhoto")?.addEventListener("change", function () {
            if (this.files && this.files[0]) {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    const photoEl = document.getElementById("photoPreview");
                    if (photoEl && ev.target?.result) photoEl.src = ev.target.result;
                };
                reader.readAsDataURL(this.files[0]);
            }
        });

        document.getElementById("processClassBtn")?.addEventListener("click", () => classRecords.processClassResults());
        document.getElementById("approveLockBtn")?.addEventListener("click", () => classRecords.togglePrincipalApproval());
        document.getElementById("promoteClassBtn")?.addEventListener("click", () => classRecords.exportPromotedRoster());

        document.getElementById("generateReportBtn")?.addEventListener("click", pdfGenerator.generatePreview);
        document.getElementById("savePdfBtn")?.addEventListener("click", pdfGenerator.savePDF);
        document.getElementById("addSubjectBtn")?.addEventListener("click", () => scoreManager.addSubject());
        document.getElementById("saveResultBtn")?.addEventListener("click", () => classRecords.saveCurrentResult());
        document.getElementById("exportClassCsvBtn")?.addEventListener("click", () => classRecords.exportCSV());
        document.getElementById("exportBackupBtn")?.addEventListener("click", () => classRecords.exportBackup());
        document.getElementById("importBackupBtn")?.addEventListener("click", () => document.getElementById("backupFileInput")?.click());
        document.getElementById("backupFileInput")?.addEventListener("change", (event) => {
            classRecords.importBackup(event.target.files?.[0]);
        });
        document.getElementById("classSummaryPdfBtn")?.addEventListener("click", () => classRecords.exportSummaryPDF());
        document.getElementById("batchPdfBtn")?.addEventListener("click", () => classRecords.exportStudentPDFPack());
        document.getElementById("saveBulkScoresBtn")?.addEventListener("click", () => classRecords.saveBulkScores());
        document.getElementById("bulkSubjectSelect")?.addEventListener("change", () => classRecords.renderBulkGrid());

        document.getElementById("mainContent")?.addEventListener("input", (event) => {
            if (event.target.matches("input, select")) classRecords.saveDraft();
        });
        document.getElementById("mainContent")?.addEventListener("change", (event) => {
            if (event.target.matches("input, select")) classRecords.saveDraft();
        });

        document.getElementById("syncDriveBtn")?.addEventListener("click", () => driveSync.syncClass());
        document.getElementById("pullDriveBtn")?.addEventListener("click", () => driveSync.pullFromDrive());
    }
};

// 3. SCORE MANAGER & TWO-PHASE POSITION ENGINE
const scoreManager = {
    init: () => {},

    computeSubjectPositionMap(overrideStudent = null, classRecordsList = null) {
        const sourceRecords = Array.isArray(classRecordsList)
            ? [...classRecordsList]
            : classRecords.recordsForClass();

        if (overrideStudent && overrideStudent.reg) {
            const targetReg = String(overrideStudent.reg).trim().toUpperCase();
            const idx = sourceRecords.findIndex(r => String(r.reg || "").trim().toUpperCase() === targetReg);
            if (idx >= 0) {
                sourceRecords[idx] = { ...sourceRecords[idx], ...overrideStudent };
            } else {
                sourceRecords.push(overrideStudent);
            }
        }

        const bySubject = new Map();
        sourceRecords.forEach(rec => {
            const regKey = String(rec.reg || "").trim().toUpperCase();
            (rec.subjects || []).forEach(subj => {
                const name = String(subj?.name || "").trim();
                if (!name) return;
                if (subj.total === null || subj.total === undefined || subj.total === "") return;
                const numTotal = Number(subj.total);
                if (!Number.isFinite(numTotal)) return;

                const subKey = name.toLowerCase();
                if (!bySubject.has(subKey)) bySubject.set(subKey, []);
                const list = bySubject.get(subKey);
                const existingIdx = list.findIndex(item => item.reg && item.reg === regKey);
                if (existingIdx >= 0) {
                    list[existingIdx] = { reg: regKey, total: numTotal };
                } else {
                    list.push({ reg: regKey, total: numTotal });
                }
            });
        });

        const positionLookup = new Map();
        bySubject.forEach((scoresList, subKey) => {
            const sorted = [...scoresList].sort((a, b) => b.total - a.total);
            const studentPosMap = new Map();
            let currentRank = 0;
            let prevScore = null;

            sorted.forEach((item, index) => {
                if (prevScore === null || item.total < prevScore) {
                    currentRank = index + 1;
                    prevScore = item.total;
                }
                if (item.reg) {
                    studentPosMap.set(item.reg, formatOrdinal(currentRank));
                }
            });

            positionLookup.set(subKey, studentPosMap);
        });

        return positionLookup;
    },

    computeSubjectAverageMap(classRecordsList = null) {
        const sourceRecords = Array.isArray(classRecordsList)
            ? classRecordsList
            : classRecords.recordsForClass();
        const stats = new Map();

        sourceRecords.forEach(rec => {
            (rec.subjects || []).forEach(subj => {
                const name = String(subj?.name || "").trim();
                if (!name || subj.total === null || subj.total === undefined || subj.total === "") return;
                const val = Number(subj.total);
                if (!Number.isFinite(val)) return;
                const key = name.toLowerCase();
                if (!stats.has(key)) stats.set(key, { sum: 0, count: 0 });
                const entry = stats.get(key);
                entry.sum += val;
                entry.count += 1;
            });
        });

        const avgMap = new Map();
        stats.forEach((entry, key) => {
            avgMap.set(key, entry.count > 0 ? (entry.sum / entry.count).toFixed(1) : "—");
        });
        return avgMap;
    },

    getSubjectPosition(subjectName, reg, positionLookup = null, overrideStudent = null) {
        // Strictly hide rankings until the whole class has been processed
        if (!classRecords.isClassProcessed()) return "Pending";
        const subKey = String(subjectName || "").trim().toLowerCase();
        const regKey = String(reg || "").trim().toUpperCase();
        if (!subKey || !regKey) return "—";
        const lookup = positionLookup || scoreManager.computeSubjectPositionMap(overrideStudent);
        return lookup.get(subKey)?.get(regKey) || "—";
    },

    refreshSubjectPositions() {
        const processed = classRecords.isClassProcessed();
        const currentReg = app.getRegNumber();
        const lookup = processed ? scoreManager.computeSubjectPositionMap() : null;

        document.querySelectorAll("#subjectsBody .subject-row").forEach(row => {
            const select = row.querySelector(".subject-select");
            const custom = row.querySelector(".custom-subject");
            const name = select?.value === "other" ? (custom?.value || "").trim() : (select?.value || "");
            const posCell = row.querySelector(".subject-position");
            if (!posCell) return;

            if (!processed) {
                posCell.innerText = name ? "Pending" : "—";
                posCell.classList.add("text-muted");
            } else {
                posCell.classList.remove("text-muted");
                posCell.innerText = scoreManager.getSubjectPosition(name, currentReg, lookup);
            }
        });
    },

    addSubject: (defaultName = "") => {
        const tbody = document.getElementById("subjectsBody");
        if (!tbody) return;
        if (tbody.children.length >= CONFIG.maxSubjects) {
            alert("Maximum subjects reached!");
            return;
        }

        const isCustom = Boolean(defaultName && !CONFIG.sampleSubjects.includes(defaultName));
        const tr = document.createElement("tr");
        tr.className = "subject-row fade-in";
        tr.innerHTML = `
            <td>
                <select class="form-select form-select-sm subject-select custom-input">
                    <option value="">Select...</option>
                    ${CONFIG.sampleSubjects.map(s => `<option value="${s}" ${!isCustom && s === defaultName ? "selected" : ""}>${s}</option>`).join("")}
                    <option value="other" ${isCustom ? "selected" : ""}>Type Subject...</option>
                </select>
                <input type="text" class="form-control form-control-sm mt-1 ${isCustom ? "" : "d-none"} custom-subject" placeholder="Subject Name" value="${isCustom ? classRecords.escape(defaultName) : ""}">
            </td>
            <td><input type="number" class="form-control form-control-sm ca-score custom-input" min="0" max="40" step="any"></td>
            <td><input type="number" class="form-control form-control-sm exam-score custom-input" min="0" max="60" step="any"></td>
            <td class="text-center fw-bold total-score">-</td>
            <td class="text-center fw-bold grade">-</td>
            <td class="text-center fw-bold subject-position text-muted">Pending</td>
            <td class="text-center">
                <button type="button" class="btn btn-sm btn-link text-danger remove-subject" aria-label="Remove subject">
                    <i class="fas fa-trash-alt"></i>
                </button>
            </td>
        `;
        tbody.appendChild(tr);
        scoreManager.attachEvents(tr);
        scoreManager.refreshSubjectPositions();
    },

    attachEvents: (row) => {
        const select = row.querySelector(".subject-select");
        const customInput = row.querySelector(".custom-subject");
        const inputs = row.querySelectorAll("input[type='number']");

        row.querySelector(".remove-subject")?.addEventListener("click", () => {
            row.remove();
            pdfGenerator.updateMetrics();
            scoreManager.refreshSubjectPositions();
        });

        select?.addEventListener("change", () => {
            if (select.value === "other") {
                customInput?.classList.remove("d-none");
            } else {
                customInput?.classList.add("d-none");
            }
            scoreManager.calculate(row);
        });

        customInput?.addEventListener("input", () => scoreManager.calculate(row));
        inputs.forEach(inp => inp.addEventListener("input", () => scoreManager.calculate(row)));
    },

    calculate: (row) => {
        const caRaw = row.querySelector(".ca-score")?.value;
        const examRaw = row.querySelector(".exam-score")?.value;
        const totalCell = row.querySelector(".total-score");
        const gradeCell = row.querySelector(".grade");

        if (caRaw === "" && examRaw === "") {
            if (totalCell) totalCell.innerText = "-";
            if (gradeCell) gradeCell.innerText = "-";
            pdfGenerator.updateMetrics();
            scoreManager.refreshSubjectPositions();
            return;
        }

        const ca = parseFloat(caRaw) || 0;
        const exam = parseFloat(examRaw) || 0;
        let total = ca + exam;
        if (total > 100) total = 100;

        let grade = "F";
        if (total >= 75) grade = "A";
        else if (total >= 65) grade = "B";
        else if (total >= 50) grade = "C";
        else if (total >= 40) grade = "D";

        if (totalCell) totalCell.innerText = String(total);
        if (gradeCell) gradeCell.innerText = grade;
        pdfGenerator.updateMetrics();
        scoreManager.refreshSubjectPositions();
    },

    getSubjectData: () => {
        const processed = classRecords.isClassProcessed();
        const rows = document.querySelectorAll(".subject-row");
        return Array.from(rows).map(row => {
            const select = row.querySelector(".subject-select");
            const custom = row.querySelector(".custom-subject");
            const name = select?.value === "other" ? (custom?.value || "").trim() : (select?.value || "");
            const caVal = row.querySelector(".ca-score")?.value;
            const examVal = row.querySelector(".exam-score")?.value;
            const totalText = row.querySelector(".total-score")?.innerText || "-";
            const gradeText = row.querySelector(".grade")?.innerText || "-";
            const posText = row.querySelector(".subject-position")?.innerText || "Pending";

            return {
                name,
                ca: caVal === "" || caVal === undefined ? null : Number(caVal),
                exam: examVal === "" || examVal === undefined ? null : Number(examVal),
                total: totalText === "-" ? null : Number(totalText),
                grade: gradeText === "-" ? "" : gradeText,
                position: (!processed || posText === "—" || posText === "Pending") ? "" : posText
            };
        });
    }
};

// 4. PDF GENERATOR
const pdfGenerator = {
    detectImageFormat: (src = "", img = null) => {
        const lower = String(src || "").toLowerCase();
        if (lower.startsWith("data:image/png") || lower.endsWith(".png")) return "PNG";
        if (lower.startsWith("data:image/webp") || lower.endsWith(".webp")) return "WEBP";
        if (lower.startsWith("data:image/gif") || lower.endsWith(".gif")) return "GIF";
        if (lower.startsWith("data:image/jpeg") || lower.startsWith("data:image/jpg") || lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
            return "JPEG";
        }
        return img ? "JPEG" : null;
    },

    drawImageProp: (doc, img, x, y, w, h, src = "") => {
        if (!img || !img.width || !img.height) return;
        const fmt = pdfGenerator.detectImageFormat(src, img);
        if (!fmt) return;

        const imgRatio = img.width / img.height;
        const boxRatio = w / h;
        let newW, newH;

        if (imgRatio > boxRatio) {
            newW = w;
            newH = w / imgRatio;
        } else {
            newH = h;
            newW = h * imgRatio;
        }

        const offsetX = x + (w - newW) / 2;
        const offsetY = y + (h - newH) / 2;

        if (newW > 0 && newH > 0) {
            try {
                doc.addImage(img, fmt, offsetX, offsetY, newW, newH);
            } catch (err) {
                console.warn("Could not embed image into PDF:", err);
            }
        }
    },

    formatPdfFileName: (studentName = "", termText = "") => {
        const cleanName = String(studentName || "STUDENT")
            .trim()
            .toUpperCase()
            .replace(/\s+/g, "_")
            .replace(/[\\/:*?"<>|]+/g, "");

        const cleanTerm = String(termText || CONFIG.currentTerm || "")
            .trim()
            .toUpperCase()
            .replace(/\s+TERM\b/g, "-TERM")
            .replace(/[\\:*?"<>|]+/g, "");

        const parts = [cleanName, cleanTerm ? `${cleanTerm} RESULT` : "RESULT"].filter(Boolean);
        return `${parts.join(" ")}.pdf`;
    },

    validateResult: () => {
        if (classRecords.isClassLocked()) {
            alert("This class is currently Approved & Locked by the Principal. Unlock it first before editing scores.");
            return false;
        }
        const errors = [];
        const name = (document.getElementById("studentName")?.value || "").trim();
        const reg = app.getRegNumber();
        const gender = document.getElementById("studentGender")?.value || "";
        const subjects = scoreManager.getSubjectData();

        if (!name) errors.push("Enter the student's full name.");
        if (!reg) errors.push("Enter or select a registration number.");
        if (!gender) errors.push("Select the student's gender.");
        if (!subjects.length) errors.push("Add at least one subject.");

        const seen = new Set();
        subjects.forEach((subject, idx) => {
            if (!subject.name) errors.push(`Select a subject in row ${idx + 1}.`);
            const key = subject.name.toLowerCase();
            if (key && seen.has(key)) errors.push(`"${subject.name}" appears more than once.`);
            if (key) seen.add(key);
            if (subject.ca === null || Number.isNaN(subject.ca) || subject.ca < 0 || subject.ca > 40) {
                errors.push(`Row ${idx + 1}: CA must be between 0 and 40.`);
            }
            if (subject.exam === null || Number.isNaN(subject.exam) || subject.exam < 0 || subject.exam > 60) {
                errors.push(`Row ${idx + 1}: Exam must be between 0 and 60.`);
            }
        });

        if (errors.length) {
            alert("Please correct the following before saving:\n\n" + errors.join("\n"));
            return false;
        }
        return true;
    },

    computeMetricsFromSubjects: (subjects = []) => {
        let totalScore = 0;
        let subjectsTaken = 0;
        let subjectsPassed = 0;
        let subjectsFailed = 0;
        let distinctions = 0;

        (subjects || []).forEach(s => {
            if (s.total === null || s.total === undefined || s.total === "") return;
            const numTotal = Number(s.total);
            if (!Number.isFinite(numTotal)) return;

            totalScore += numTotal;
            subjectsTaken++;

            const grade = s.grade || (
                numTotal >= 75 ? "A" :
                numTotal >= 65 ? "B" :
                numTotal >= 50 ? "C" :
                numTotal >= 40 ? "D" : "F"
            );

            if (grade === "A") {
                distinctions++;
                subjectsPassed++;
            } else if (["B", "C", "D"].includes(grade)) {
                subjectsPassed++;
            } else {
                subjectsFailed++;
            }
        });

        const average = subjectsTaken > 0 ? (totalScore / subjectsTaken).toFixed(1) : "0.0";
        return { totalScore, subjectsTaken, subjectsPassed, subjectsFailed, distinctions, average };
    },

    calculateMetrics: () => {
        return pdfGenerator.computeMetricsFromSubjects(scoreManager.getSubjectData());
    },

    updateMetrics: () => {},

    buildReportPDF: async (data) => {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ unit: "mm", format: "a4" });
        const PW = 210, PH = 297, ML = 14, MR = 14;
        const CW = PW - ML - MR;

        const setT = (...c) => doc.setTextColor(...c);
        const setF = (...c) => doc.setFillColor(...c);
        const setD = (...c) => doc.setDrawColor(...c);
        const BLACK = [20, 20, 20], MID = [80, 80, 80], LIGHT = [200, 200, 200],
              VLIGHT = [248, 248, 248], WHITE = [255, 255, 255];

        const subjects = Array.isArray(data.subjects) ? data.subjects : [];
        const metrics = data.metrics || pdfGenerator.computeMetricsFromSubjects(subjects);
        const classRecs = classRecords.recordsForClass();
        const posLookup = scoreManager.computeSubjectPositionMap(null, classRecs);
        const subjAvgLookup = scoreManager.computeSubjectAverageMap(classRecs);
        const classSize = classRecs.length || 1;
        const overallPosDisplay = data.overallPosition
            ? `${data.overallPosition} of ${classSize}`
            : "—";

        let y = ML;

        // 1. HEADER
        try {
            const logoSrc = "latter-glory logo.png";
            const logoImg = await pdfGenerator.loadImage(logoSrc);
            if (logoImg) pdfGenerator.drawImageProp(doc, logoImg, ML, y, 22, 22, logoSrc);
        } catch (_) {}

        doc.setFont("helvetica", "bold").setFontSize(15);
        setT(...BLACK);
        doc.text("LATTER GLORY ACADEMY", PW / 2, y + 8, { align: "center" });

        doc.setFont("helvetica", "italic").setFontSize(9);
        setT(...MID);
        doc.text("Knowledge, Skill and Integrity", PW / 2, y + 14, { align: "center" });

        doc.setFont("helvetica", "normal").setFontSize(8);
        setT(...MID);
        doc.text("Tel: (+234) 8162873036  |  lattergloryacademy.com.ng", PW / 2, y + 19, { align: "center" });

        y += 24;
        setD(...BLACK);
        doc.setLineWidth(0.7);
        doc.line(ML, y, PW - MR, y);
        doc.setLineWidth(0.2);
        doc.line(ML, y + 2.5, PW - MR, y + 2.5);

        y += 7;
        doc.setFont("helvetica", "bold").setFontSize(10);
        setT(...BLACK);
        doc.text("STUDENT ACADEMIC REPORT CARD", PW / 2, y, { align: "center" });
        y += 4;
        doc.setFont("helvetica", "normal").setFontSize(8);
        setT(...MID);
        doc.text(String(data.term || CONFIG.currentTerm), PW / 2, y, { align: "center" });

        // 2. STUDENT INFO BOX (includes Year Joined & Overall Class Position)
        y += 6;
        const IY = y, IH = 38;
        const photoW = 26, photoH = 32;
        const photoX = PW - MR - photoW - 1, photoY = IY + 3;

        setD(...LIGHT);
        doc.setLineWidth(0.5);
        doc.rect(ML, IY, CW, IH, "D");

        setD(120, 120, 120);
        doc.setLineWidth(0.5);
        doc.rect(photoX, photoY, photoW, photoH, "D");
        doc.setFont("helvetica", "normal").setFontSize(6);
        setT(160, 160, 160);
        doc.text("PHOTO", photoX + photoW / 2, photoY + photoH / 2, { align: "center" });

        const photoSrc = data.photoSrc || "";
        if (photoSrc && !photoSrc.includes("base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=")) {
            try {
                const tmpImg = await pdfGenerator.loadImage(photoSrc);
                if (tmpImg) pdfGenerator.drawImageProp(doc, tmpImg, photoX, photoY, photoW, photoH, photoSrc);
            } catch (_) {}
        }

        const L1 = ML + 3, V1 = ML + 31, L2 = ML + 95, V2 = ML + 123;
        const infoRow = (lbl1, val1, lbl2, val2, ry, isLast = false) => {
            if (!isLast) {
                setD(...LIGHT);
                doc.setLineWidth(0.3);
                doc.line(ML + 1, ry + 3.4, photoX - 2, ry + 3.4);
            }
            doc.setFont("helvetica", "bold").setFontSize(7);
            setT(...MID);
            doc.text(lbl1 + ":", L1, ry);
            doc.setFont("helvetica", "normal").setFontSize(8);
            setT(...BLACK);
            doc.text(String(val1 || "—").substring(0, 32), V1, ry);
            if (lbl2) {
                doc.setFont("helvetica", "bold").setFontSize(7);
                setT(...MID);
                doc.text(lbl2 + ":", L2, ry);
                doc.setFont("helvetica", "bold").setFontSize(8);
                setT(...BLACK);
                doc.text(String(val2 || "—"), V2, ry);
            }
        };

        let iy = IY + 8.5;
        infoRow("STUDENT NAME", String(data.name || "").toUpperCase(), "REG. NO.", data.reg || "", iy);
        iy += 8.5;
        infoRow("CLASS", data.studentClass || "", "GENDER", data.gender || "", iy);
        iy += 8.5;
        infoRow("YEAR JOINED", data.yearJoined || "—", "CLASS POSITION", overallPosDisplay, iy);
        iy += 8.5;
        infoRow("NEXT RESUMPTION", data.resumptionDate || "", "SESSION", data.session || CONFIG.getSession(), iy, true);

        // 3. SUBJECT TABLE (includes Class Avg & per-subject POS.)
        y = IY + IH + 6;
        const cols = [
            { w: 7, label: "#", align: "center" },
            { w: 67, label: "SUBJECT", align: "left" },
            { w: 18, label: "CA (40)", align: "center" },
            { w: 18, label: "EXAM (60)", align: "center" },
            { w: 20, label: "TOTAL", align: "center" },
            { w: 20, label: "CLASS AVG", align: "center" },
            { w: 14, label: "GRADE", align: "center" },
            { w: 18, label: "POS.", align: "center" }
        ];
        let cx = ML;
        cols.forEach(c => { c.x = cx; cx += c.w; });

        const TRH = 6.8, THH = 7.8;
        const drawTblHeader = (ty) => {
            setF(...BLACK);
            doc.rect(ML, ty, CW, THH, "F");
            doc.setFont("helvetica", "bold").setFontSize(7.4);
            setT(...WHITE);
            cols.forEach(c => {
                const tx = c.align === "left" ? c.x + 2 : c.x + c.w / 2;
                doc.text(c.label, tx, ty + 5.2, { align: c.align === "left" ? "left" : "center" });
            });
            setD(80, 80, 80);
            doc.setLineWidth(0.2);
            cols.slice(1).forEach(c => doc.line(c.x, ty, c.x, ty + THH));
            return ty + THH;
        };

        const validSubjects = subjects.filter(s => s && s.name && s.total !== null && s.total !== undefined && s.total !== "");
        const RESERVE = 88;
        let tableTopY = y;
        y = drawTblHeader(y);

        validSubjects.forEach((rdata, rowIdx) => {
            if (y + TRH > PH - RESERVE) {
                setD(...BLACK);
                doc.setLineWidth(0.5);
                doc.line(ML, tableTopY, ML, y);
                doc.line(ML + CW, tableTopY, ML + CW, y);
                doc.addPage();
                y = ML + 2;
                doc.setFont("helvetica", "italic").setFontSize(7);
                setT(...LIGHT);
                doc.text("(Continued from previous page)", ML + CW, y, { align: "right" });
                y += 4;
                tableTopY = y;
                y = drawTblHeader(y);
            }

            if (rowIdx % 2 === 1) {
                setF(...VLIGHT);
                doc.rect(ML, y, CW, TRH, "F");
            }

            setD(...LIGHT);
            doc.setLineWidth(0.3);
            doc.line(ML, y + TRH, ML + CW, y + TRH);
            cols.slice(1).forEach(c => doc.line(c.x, y, c.x, y + TRH));

            const subjPos = rdata.position || scoreManager.getSubjectPosition(rdata.name, data.reg, posLookup);
            const subjAvg = subjAvgLookup.get(String(rdata.name || "").trim().toLowerCase()) || "—";

            const vals = [
                String(rowIdx + 1),
                String(rdata.name),
                rdata.ca !== null && rdata.ca !== undefined ? String(rdata.ca) : "",
                rdata.exam !== null && rdata.exam !== undefined ? String(rdata.exam) : "",
                String(rdata.total),
                String(subjAvg),
                String(rdata.grade || ""),
                String(subjPos || "—")
            ];

            vals.forEach((v, i) => {
                const c = cols[i];
                const tx = c.align === "left" ? c.x + 2 : c.x + c.w / 2;
                doc.setFont("helvetica", (i === 4 || i >= 6) ? "bold" : "normal");
                doc.setFontSize(8);
                setT(...BLACK);
                doc.text(v, tx, y + 4.8, { align: c.align === "left" ? "left" : "center" });
            });
            y += TRH;
        });

        setD(...BLACK);
        doc.setLineWidth(0.5);
        doc.rect(ML, tableTopY, CW, y - tableTopY, "D");

        // 4. PERFORMANCE SUMMARY BAND
        y += 5;
        const sumH = 20;
        setF(...VLIGHT);
        setD(...LIGHT);
        doc.setLineWidth(0.5);
        doc.rect(ML, y, CW, sumH, "FD");

        const sumItems = [
            { label: "SUBJECTS TAKEN", val: String(metrics.subjectsTaken) },
            { label: "PASSED (D & ↑)", val: String(metrics.subjectsPassed) },
            { label: "FAILED (F)", val: String(metrics.subjectsFailed) },
            { label: "DISTINCTIONS (A)", val: String(metrics.distinctions) },
            { label: "AVERAGE SCORE", val: metrics.average + "%" }
        ];
        const scW = CW / sumItems.length;
        sumItems.forEach((si, i) => {
            const sx = ML + i * scW;
            if (i > 0) {
                setD(...LIGHT);
                doc.setLineWidth(0.3);
                doc.line(sx, y, sx, y + sumH);
            }
            doc.setFont("helvetica", "bold").setFontSize(7);
            setT(...MID);
            doc.text(si.label, sx + scW / 2, y + 7, { align: "center" });
            doc.setFont("helvetica", "bold").setFontSize(13);
            setT(...BLACK);
            doc.text(si.val, sx + scW / 2, y + 16, { align: "center" });
        });

        // 5. REMARKS
        y += sumH + 7;
        const drawRemark = (label, value, labelWidth, ry) => {
            doc.setFont("helvetica", "bold").setFontSize(8);
            setT(50, 50, 50);
            doc.text(label, ML, ry);
            doc.setFont("helvetica", "normal");
            setT(...BLACK);
            doc.text(String(value || ""), ML + labelWidth, ry);
            setD(...LIGHT);
            doc.setLineWidth(0.3);
            doc.line(ML + labelWidth - 2, ry + 1.5, ML + CW, ry + 1.5);
        };

        drawRemark("CLASS TEACHER'S REMARK:", data.teacherComment || "", 54, y);
        y += 8;
        drawRemark("PRINCIPAL'S REMARK:", data.principalComment || "", 44, y);
        y += 8;
        doc.setFont("helvetica", "bold").setFontSize(8);
        setT(50, 50, 50);
        doc.text("NEXT TERM BEGINS:", ML, y);
        doc.setFont("helvetica", "normal");
        setT(...BLACK);
        doc.text(String(data.resumptionDate || ""), ML + 44, y);

        // 6. SIGNATURES
        y += 18;
        const sigW = 65;
        setD(70, 70, 70);
        doc.setLineWidth(0.5);
        doc.line(ML, y, ML + sigW, y);
        doc.line(ML + CW - sigW, y, ML + CW, y);
        doc.setFont("helvetica", "normal").setFontSize(8);
        setT(...MID);
        doc.text("Class Teacher's Signature & Date", ML, y + 4.5);
        doc.text("Principal's Signature & Date", ML + CW - sigW, y + 4.5);

        // 7. FOOTER
        const fY = PH - 12;
        setD(...LIGHT);
        doc.setLineWidth(0.3);
        doc.line(ML, fY - 4, ML + CW, fY - 4);
        doc.setFont("helvetica", "italic").setFontSize(8);
        setT(...MID);
        doc.text("Knowledge, Skill and Integrity", PW / 2, fY, { align: "center" });
        doc.setFont("helvetica", "normal").setFontSize(7);
        setT(180, 180, 180);
        doc.text("Any alteration renders this document invalid  ·  Powered by PraixTech", PW / 2, fY + 4, { align: "center" });

        return doc;
    },

    createPDF: async () => {
        const reg = app.getRegNumber();
        const saved = classRecords.read(classRecords.storageKey)[classRecords.recordKey(app.selectedClass, reg)];
        const payload = classRecords.currentPayload();
        payload.overallPosition = saved?.overallPosition || "";
        payload.photoSrc = document.getElementById("photoPreview")?.src || "";
        return pdfGenerator.buildReportPDF(payload);
    },

    generatePreview: async () => {
        if (!classRecords.isClassProcessed()) {
            alert("Process the class results first before previewing report cards.");
            return;
        }
        const btn = document.getElementById("generateReportBtn");
        const originalText = btn ? btn.innerHTML : "";
        if (btn) {
            btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generating...';
            btn.disabled = true;
        }

        try {
            const doc = await pdfGenerator.createPDF();
            const pdfData = doc.output("datauristring");
            const container = document.getElementById("reportPreview");
            if (container) {
                container.classList.remove("d-none");
                container.innerHTML = `<iframe src="${pdfData}" width="100%" height="600px" style="border:none; border-radius: 8px;"></iframe>`;
            }
        } catch (error) {
            console.error("Preview PDF error:", error);
            alert("Error generating PDF preview. Check console for details.");
        } finally {
            if (btn) {
                btn.innerHTML = originalText;
                btn.disabled = false;
            }
        }
    },

    savePDF: async () => {
        if (!classRecords.isClassProcessed()) {
            alert("Process the class results first before downloading PDF report cards.");
            return;
        }
        const reg = app.getRegNumber();
        const saved = classRecords.read(classRecords.storageKey)[classRecords.recordKey(app.selectedClass, reg)];
        const payload = classRecords.currentPayload();
        payload.overallPosition = saved?.overallPosition || "";
        payload.photoSrc = document.getElementById("photoPreview")?.src || "";

        const doc = await pdfGenerator.buildReportPDF(payload);
        const fileName = pdfGenerator.formatPdfFileName(payload.name, payload.term);
        doc.save(fileName);
    },

    loadImage: (url) => {
        return new Promise(resolve => {
            if (!url) return resolve(null);
            const img = new Image();
            if (!String(url).startsWith("data:") && !String(url).startsWith("blob:")) {
                img.crossOrigin = "Anonymous";
            }
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = url;
        });
    }
};

// 5. CLASS RECORDS & TWO-PHASE PROCESSING ENGINE
const classRecords = {
    storageKey: "lga_result_records_v2",
    draftKey: "lga_result_drafts_v2",
    metaKey: "lga_workspace_meta_v2",
    processingKey: "lga_class_processing_v2",

    read(key) {
        try {
            return JSON.parse(localStorage.getItem(key) || "{}");
        } catch (error) {
            console.warn("Local storage could not be read.", error);
            return {};
        }
    },

    write(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            const status = document.getElementById("autosaveStatus");
            if (status) status.innerHTML = '<i class="fas fa-check-circle me-1"></i> Saved on this device';
            return true;
        } catch (error) {
            console.error("Local storage write failed:", error);
            const status = document.getElementById("autosaveStatus");
            if (status) status.textContent = "Storage full/unavailable — export a backup";
            alert("This browser could not save the data. Please export a backup and free browser storage.");
            return false;
        }
    },

    classStateKey(cls = app.selectedClass) {
        return `${CONFIG.currentTerm}::${app.normalizeClass(cls || "")}`;
    },

    getClassProcessingState(cls = app.selectedClass) {
        const all = this.read(this.processingKey);
        return all[this.classStateKey(cls)] || {
            processed: false,
            locked: false,
            processedAt: null,
            lockedAt: null,
            summary: null
        };
    },

    isClassProcessed(cls = app.selectedClass) {
        return Boolean(this.getClassProcessingState(cls).processed);
    },

    isClassLocked(cls = app.selectedClass) {
        return Boolean(this.getClassProcessingState(cls).locked);
    },

    setClassProcessingState(patch, cls = app.selectedClass) {
        const all = this.read(this.processingKey);
        const key = this.classStateKey(cls);
        const current = this.getClassProcessingState(cls);
        all[key] = { ...current, ...patch };
        this.write(this.processingKey, all);
        this.syncProcessingUI();
    },

    syncProcessingUI() {
        const state = this.getClassProcessingState();
        const processed = Boolean(state.processed);
        const locked = Boolean(state.locked);
        const rosterCount = this.rosterForClass().length;
        const savedCount = this.recordsForClass().length;

        // Toggle all buttons that require processed class rankings
        document.querySelectorAll('[data-requires-processed="true"]').forEach(btn => {
            btn.classList.toggle("d-none", !processed);
        });

        // Update Save button wording & lock state
        const saveBtn = document.getElementById("saveResultBtn");
        if (saveBtn) {
            saveBtn.disabled = locked;
            saveBtn.innerHTML = locked
                ? '<i class="fas fa-lock me-2"></i> Locked by Principal'
                : '<i class="fas fa-inbox me-2"></i> Save for processing';
        }

        const bulkSaveBtn = document.getElementById("saveBulkScoresBtn");
        if (bulkSaveBtn) {
            bulkSaveBtn.disabled = locked;
        }

        // Update processing badge
        const badge = document.getElementById("classProcessingBadge");
        if (badge) {
            if (processed) {
                const ts = state.processedAt ? ` · ${this.formatTimestamp(state.processedAt)}` : "";
                badge.className = "proc-badge is-processed";
                badge.innerHTML = `<i class="fas fa-check-circle me-1"></i> Class Processed (${savedCount}/${rosterCount} students)${this.escape(ts)}`;
            } else {
                badge.className = "proc-badge is-pending";
                badge.innerHTML = `<i class="fas fa-hourglass-half me-1"></i> Pending Class Processing (${savedCount}/${rosterCount} staged)`;
            }
        }

        // Principal lock badge & button
        const lockBadge = document.getElementById("principalApprovalBadge");
        const lockBtn = document.getElementById("approveLockBtn");
        if (lockBadge) {
            lockBadge.classList.toggle("d-none", !locked);
        }
        if (lockBtn) {
            lockBtn.innerHTML = locked
                ? '<i class="fas fa-unlock me-1"></i> Unlock Class'
                : '<i class="fas fa-shield-alt me-1"></i> Approve &amp; Lock';
        }

        // KPI subtext
        const subEl = document.getElementById("statProcessingSub");
        if (subEl) {
            subEl.textContent = processed
                ? (locked ? "Processed & Principal locked" : "Processed — rankings active")
                : "Staged — awaiting class processing";
        }
    },

    processClassResults() {
        if (this.isClassLocked()) {
            alert("This class is currently Approved & Locked. Unlock it first to re-process.");
            return;
        }
        const roster = this.rosterForClass();
        const records = this.recordsForClass();
        if (!records.length) {
            alert("No student records have been staged yet. Save at least one student for processing first.");
            return;
        }

        if (roster.length > records.length) {
            const missing = roster.length - records.length;
            const ok = confirm(
                `${missing} rostered student(s) in ${app.formatClass(app.selectedClass)} have not been staged yet.\n\n` +
                `Click OK to process class rankings using the ${records.length} staged student(s), or Cancel to finish entering the rest first.`
            );
            if (!ok) return;
        }

        const allRecords = this.read(this.storageKey);

        // Temporarily mark processed so getSubjectPosition computes real ranks
        this.setClassProcessingState({ processed: true, processedAt: new Date().toISOString() });

        const posLookup = scoreManager.computeSubjectPositionMap(null, records);

        // Compute overall class position based on average score (ties share rank)
        const rankedOverall = [...records].sort(
            (a, b) => Number(b.metrics?.average || 0) - Number(a.metrics?.average || 0)
        );
        const overallRankMap = new Map();
        let prevAvg = null;
        let currentRank = 0;

        rankedOverall.forEach((rec, idx) => {
            const avg = Number(rec.metrics?.average || 0);
            if (prevAvg === null || avg < prevAvg) {
                currentRank = idx + 1;
                prevAvg = avg;
            }
            overallRankMap.set(String(rec.reg).trim().toUpperCase(), formatOrdinal(currentRank));
        });

        const processedAt = new Date().toISOString();
        records.forEach(rec => {
            const regKey = String(rec.reg || "").trim().toUpperCase();
            const key = this.recordKey(rec.studentClass, rec.reg);
            (rec.subjects || []).forEach(s => {
                s.position = scoreManager.getSubjectPosition(s.name, regKey, posLookup);
            });
            rec.overallPosition = overallRankMap.get(regKey) || "—";
            rec.processedAt = processedAt;
            allRecords[key] = rec;
        });

        this.write(this.storageKey, allRecords);

        const analyticsSummary = this.buildAnalyticsSnapshot();
        this.setClassProcessingState({
            processed: true,
            processedAt,
            summary: analyticsSummary
        });

        this.renderRoster();
        this.updateDashboard();
        scoreManager.refreshSubjectPositions();

        alert(
            `✓ ${app.formatClass(app.selectedClass)} processed successfully!\n\n` +
            `• ${records.length} student(s) ranked across all subjects & overall class position\n` +
            `• Management analytics compiled\n` +
            `• PDF Report Cards, Batch ZIP, CSV, and Google Drive Sync are now unlocked.`
        );
    },

    togglePrincipalApproval() {
        const currentlyLocked = this.isClassLocked();
        if (!currentlyLocked) {
            const key = prompt("Enter Principal / Admin Key to Approve & Lock this class:");
            if (key !== CONFIG.adminKey) {
                if (key !== null) alert("Invalid key. Class was not locked.");
                return;
            }
            this.setClassProcessingState({
                locked: true,
                lockedAt: new Date().toISOString()
            });
            alert(`✓ ${app.formatClass(app.selectedClass)} is now Approved & Locked.`);
        } else {
            const key = prompt("Enter Principal / Admin Key to unlock this class for edits:");
            if (key !== CONFIG.adminKey) {
                if (key !== null) alert("Invalid key. Class remains locked.");
                return;
            }
            this.setClassProcessingState({
                locked: false,
                lockedAt: null
            });
            alert(`Class unlocked. Note: saving any score edit will require re-processing the class.`);
        }
    },

    exportPromotedRoster() {
        const records = this.recordsForClass();
        if (!records.length) {
            alert("No processed records found for this class.");
            return;
        }
        const promotionMap = {
            JSS1: "JSS 2",
            JSS2: "JSS 3",
            JSS3: "SSS 1",
            SSS1: "SSS 2",
            SSS2: "SSS 3",
            SSS3: "GRADUATED"
        };
        const currentCode = app.normalizeClass(app.selectedClass);
        const nextClass = promotionMap[currentCode] || app.formatClass(app.selectedClass);

        const savedByReg = new Map(records.map(r => [String(r.reg).trim().toUpperCase(), r]));
        const updatedRoster = app.studentsDB.map(student => {
            if (app.normalizeClass(student.class) !== currentCode) return student;
            const rec = savedByReg.get(String(student.regNumber).trim().toUpperCase());
            const avg = Number(rec?.metrics?.average ?? 0);
            const promoted = !rec || avg >= 40;
            return {
                ...student,
                class: promoted ? nextClass : app.formatClass(currentCode),
                promotionStatus: promoted ? `Promoted to ${nextClass}` : "Advised to Repeat",
                lastTermAverage: rec ? Number(avg.toFixed(1)) : null
            };
        });

        const fileName = `students_promoted_${app.formatClass(currentCode)}_to_${nextClass}.json`.replace(/[^a-z0-9_.-]/gi, "_");
        this.downloadBlob(
            new Blob([JSON.stringify(updatedRoster, null, 2)], { type: "application/json" }),
            fileName
        );
        alert(
            `✓ Exported promoted roster (${fileName}).\n\n` +
            `All permanent registration numbers (e.g. LGA/2601001) were preserved unchanged.`
        );
    },

    formatTimestamp(isoString) {
        if (!isoString) return "";
        const d = new Date(isoString);
        if (Number.isNaN(d.getTime())) return String(isoString);
        return d.toLocaleString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit"
        });
    },

    fileTimestamp(date = new Date()) {
        const pad = n => String(n).padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
    },

    setBackupBadge(label, type = "success") {
        const badge = document.getElementById("backupStatusBadge");
        if (!badge) return;
        if (!label) {
            badge.textContent = "";
            badge.className = "sync-status";
            return;
        }
        badge.className = `sync-status ${type}`;
        badge.innerHTML = `<i class="fas fa-history me-1"></i> ${this.escape(label)}`;
    },

    saveWorkspaceMeta(patch) {
        const current = this.read(this.metaKey);
        const next = { ...current, ...patch };
        try {
            localStorage.setItem(this.metaKey, JSON.stringify(next));
        } catch (_) {}
        return next;
    },

    restoreWorkspaceBadges() {
        const meta = this.read(this.metaKey);
        if (meta.lastBackupRestoredAt) {
            const sourceName = meta.lastBackupFile ? ` (${meta.lastBackupFile})` : "";
            this.setBackupBadge(`Backup restored: ${this.formatTimestamp(meta.lastBackupRestoredAt)}${sourceName}`, "success");
        } else if (meta.lastBackupExportedAt) {
            this.setBackupBadge(`Last backup exported: ${this.formatTimestamp(meta.lastBackupExportedAt)}`, "success");
        }

        const driveEl = document.getElementById("driveSyncStatus");
        if (driveEl && meta.lastDriveAction) {
            driveEl.className = "sync-status success";
            driveEl.innerHTML = `<i class="fas fa-check-circle me-1"></i> ${this.escape(meta.lastDriveAction)}`;
        }
    },

    buildAnalyticsSnapshot() {
        const classes = [...new Set([
            ...CONFIG.classes.map(app.normalizeClass),
            ...Object.values(this.read(this.storageKey)).map(r => app.normalizeClass(r.studentClass))
        ].filter(Boolean))];

        const allRecords = Object.values(this.read(this.storageKey));
        const byClass = {};

        classes.forEach(clsCode => {
            const clsRecords = allRecords.filter(r =>
                r.term === CONFIG.currentTerm && app.normalizeClass(r.studentClass) === clsCode
            );
            if (!clsRecords.length) return;

            const averages = clsRecords.map(r => Number(r.metrics?.average)).filter(Number.isFinite);
            const classAverage = averages.length
                ? Number((averages.reduce((a, b) => a + b, 0) / averages.length).toFixed(2))
                : null;
            const passedStudents = averages.filter(a => a >= 40).length;
            const classPassRate = averages.length
                ? Number(((passedStudents / averages.length) * 100).toFixed(1))
                : 0;
            const top = [...clsRecords].sort((a, b) => Number(b.metrics?.average || 0) - Number(a.metrics?.average || 0))[0];
            const atRiskStudents = clsRecords
                .filter(r => Number(r.metrics?.average || 0) < 40)
                .map(r => ({ name: r.name, reg: r.reg, average: Number(r.metrics?.average || 0) }));

            const subjectMap = {};
            clsRecords.forEach(rec => (rec.subjects || []).forEach(s => {
                if (s.total === null || s.total === undefined || !s.name) return;
                const val = Number(s.total);
                if (!subjectMap[s.name]) {
                    subjectMap[s.name] = {
                        count: 0,
                        sum: 0,
                        passed: 0,
                        highest: val,
                        lowest: val,
                        grades: { A: 0, B: 0, C: 0, D: 0, F: 0 }
                    };
                }
                const entry = subjectMap[s.name];
                entry.count++;
                entry.sum += val;
                if (val >= 40) entry.passed++;
                if (val > entry.highest) entry.highest = val;
                if (val < entry.lowest) entry.lowest = val;
                const g = s.grade || (val >= 75 ? "A" : val >= 65 ? "B" : val >= 50 ? "C" : val >= 40 ? "D" : "F");
                if (entry.grades[g] !== undefined) entry.grades[g]++;
            }));

            const subjects = Object.entries(subjectMap).map(([subject, stats]) => ({
                subject,
                students: stats.count,
                average: Number((stats.sum / stats.count).toFixed(2)),
                highest: stats.highest,
                lowest: stats.lowest,
                passRate: Number(((stats.passed / stats.count) * 100).toFixed(1)),
                grades: stats.grades
            }));

            byClass[app.formatClass(clsCode)] = {
                processed: this.isClassProcessed(clsCode),
                savedStudents: clsRecords.length,
                classAverage,
                classPassRate,
                topPerformer: top ? { name: top.name, reg: top.reg, average: Number(top.metrics?.average || 0) } : null,
                atRiskCount: atRiskStudents.length,
                atRiskStudents,
                subjects
            };
        });

        return {
            term: CONFIG.currentTerm,
            session: CONFIG.getSession(),
            generatedAt: new Date().toISOString(),
            classes: byClass
        };
    },

    recordKey(studentClass, reg) {
        return `${CONFIG.currentTerm}::${app.normalizeClass(studentClass)}::${String(reg || "").trim().toUpperCase()}`;
    },

    currentIdentity() {
        return {
            name: (document.getElementById("studentName")?.value || "").trim(),
            reg: app.getRegNumber(),
            studentClass: document.getElementById("studentClass")?.value || app.formatClass(app.selectedClass || ""),
            gender: document.getElementById("studentGender")?.value || "",
            yearJoined: (document.getElementById("studentYearJoined")?.value || "").trim(),
            recordedBy: (document.getElementById("recordedByInput")?.value || "").trim()
        };
    },

    currentPayload() {
        const identity = this.currentIdentity();
        return {
            ...identity,
            term: CONFIG.currentTerm,
            session: CONFIG.getSession(),
            subjects: scoreManager.getSubjectData(),
            metrics: pdfGenerator.calculateMetrics(),
            teacherComment: document.getElementById("classTeacherComment")?.value || "",
            principalComment: document.getElementById("principalComment")?.value || "",
            resumptionDate: document.getElementById("resumptionDateValue")?.textContent || "",
            updatedAt: new Date().toISOString()
        };
    },

    saveDraft() {
        if (this.isClassLocked()) return;
        const identity = this.currentIdentity();
        if (!identity.reg || !identity.name || !identity.studentClass) return;
        const drafts = this.read(this.draftKey);
        drafts[this.recordKey(identity.studentClass, identity.reg)] = this.currentPayload();
        this.write(this.draftKey, drafts);
    },

    applyRecordToForm(record) {
        if (!record) return;
        const nameEl = document.getElementById("studentName");
        const genderEl = document.getElementById("studentGender");
        const yearJoinedEl = document.getElementById("studentYearJoined");
        const recordedByEl = document.getElementById("recordedByInput");
        const teacherEl = document.getElementById("classTeacherComment");
        const principalEl = document.getElementById("principalComment");
        const tbody = document.getElementById("subjectsBody");

        if (nameEl) nameEl.value = record.name || "";
        if (genderEl) genderEl.value = record.gender || "";
        if (yearJoinedEl && record.yearJoined) yearJoinedEl.value = record.yearJoined;
        if (recordedByEl && record.recordedBy) recordedByEl.value = record.recordedBy;
        if (teacherEl && record.teacherComment) teacherEl.value = record.teacherComment;
        if (principalEl && record.principalComment) principalEl.value = record.principalComment;

        if (tbody) {
            tbody.innerHTML = "";
            (record.subjects || []).forEach(subject => {
                scoreManager.addSubject(subject.name || "");
                const row = tbody.lastElementChild;
                if (!row) return;
                const caInput = row.querySelector(".ca-score");
                const examInput = row.querySelector(".exam-score");
                if (caInput) caInput.value = subject.ca ?? "";
                if (examInput) examInput.value = subject.exam ?? "";
                scoreManager.calculate(row);
            });
            if (!(record.subjects || []).length) {
                scoreManager.addSubject("English Language");
                scoreManager.addSubject("Mathematics");
            }
        }
        scoreManager.refreshSubjectPositions();
    },

    restoreSavedResult(reg) {
        const key = this.recordKey(app.selectedClass, reg);
        const saved = this.read(this.storageKey)[key];
        if (!saved) return;
        this.applyRecordToForm(saved);
    },

    restoreDraft(reg) {
        const key = this.recordKey(app.selectedClass, reg);
        const draft = this.read(this.draftKey)[key];
        if (!draft) return;
        if (!confirm("A saved draft exists for this student. Restore it?")) return;
        this.applyRecordToForm(draft);
    },

    saveCurrentResult() {
        if (!pdfGenerator.validateResult()) return;
        const payload = this.currentPayload();
        // Clear any stale positions until class processing runs
        payload.overallPosition = "";
        payload.subjects = (payload.subjects || []).map(s => ({ ...s, position: "" }));

        const key = this.recordKey(payload.studentClass, payload.reg);
        const records = this.read(this.storageKey);
        records[key] = payload;
        if (!this.write(this.storageKey, records)) return;

        const drafts = this.read(this.draftKey);
        delete drafts[key];
        this.write(this.draftKey, drafts);

        // Reset class processed flag so stale rankings are never shown
        this.setClassProcessingState({ processed: false, processedAt: null });

        this.renderRoster();
        this.updateDashboard();
        scoreManager.refreshSubjectPositions();
        alert("✓ Student staged for processing. Once all students in this class are saved, click 'Process Class Results'.");
    },

    recordsForClass() {
        const all = this.read(this.storageKey);
        const cls = app.normalizeClass(app.selectedClass || "");
        return Object.values(all).filter(r =>
            r.term === CONFIG.currentTerm && app.normalizeClass(r.studentClass) === cls
        );
    },

    rosterForClass() {
        const cls = app.normalizeClass(app.selectedClass || "");
        const registered = app.studentsDB.filter(s => app.normalizeClass(s.class) === cls);
        const saved = this.recordsForClass();
        const map = new Map();

        registered.forEach(s => map.set(String(s.regNumber).toUpperCase(), s));
        saved.forEach(r => {
            const k = String(r.reg).toUpperCase();
            if (!map.has(k)) {
                map.set(k, {
                    name: r.name,
                    regNumber: r.reg,
                    gender: r.gender,
                    yearJoined: r.yearJoined,
                    class: r.studentClass
                });
            }
        });

        return [...map.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    },

    populateBulkSubjects() {
        const select = document.getElementById("bulkSubjectSelect");
        if (!select) return;
        const current = select.value;
        select.innerHTML = '<option value="">Choose subject</option>';
        CONFIG.sampleSubjects.forEach(subject => select.add(new Option(subject, subject)));
        select.value = current;
    },

    renderBulkGrid() {
        const body = document.getElementById("bulkScoresBody");
        const subject = document.getElementById("bulkSubjectSelect")?.value;
        if (!body || !app.selectedClass) return;

        if (!subject) {
            body.innerHTML = '<tr><td colspan="4" class="empty-state">Choose a subject above to load the class score sheet.</td></tr>';
            return;
        }

        const records = this.read(this.storageKey);
        const roster = this.rosterForClass();
        if (!roster.length) {
            body.innerHTML = '<tr><td colspan="4" class="empty-state">No students are listed in this class yet.</td></tr>';
            return;
        }

        body.innerHTML = roster.map(student => {
            const reg = String(student.regNumber || "");
            const saved = records[this.recordKey(student.class || app.selectedClass, reg)];
            const existing = (saved?.subjects || []).find(s => String(s.name).toLowerCase() === subject.toLowerCase());
            return `<tr data-bulk-reg="${this.escape(reg)}">
                <td><strong>${this.escape(student.name || "")}</strong><span class="student-sub">${this.escape(reg)}</span></td>
                <td><input type="number" class="bulk-ca" min="0" max="40" step="1" inputmode="numeric" value="${existing?.ca ?? ""}" aria-label="${this.escape(student.name)} CA score"></td>
                <td><input type="number" class="bulk-exam" min="0" max="60" step="1" inputmode="numeric" value="${existing?.exam ?? ""}" aria-label="${this.escape(student.name)} exam score"></td>
                <td class="bulk-total">${existing?.total ?? "—"}</td>
            </tr>`;
        }).join("");

        body.querySelectorAll("tr").forEach(row => {
            const update = () => {
                const ca = row.querySelector(".bulk-ca")?.value;
                const exam = row.querySelector(".bulk-exam")?.value;
                row.querySelector(".bulk-total").textContent = (ca !== "" && exam !== "") ? Number(ca) + Number(exam) : "—";
            };
            row.querySelector(".bulk-ca")?.addEventListener("input", update);
            row.querySelector(".bulk-exam")?.addEventListener("input", update);
        });
    },

    saveBulkScores() {
        if (this.isClassLocked()) {
            alert("This class is Approved & Locked by the Principal. Unlock it first before editing.");
            return;
        }
        const subject = document.getElementById("bulkSubjectSelect")?.value;
        if (!subject) return alert("Choose a subject before entering scores.");
        const rows = [...document.querySelectorAll("#bulkScoresBody tr[data-bulk-reg]")];
        if (!rows.length) return alert("There are no students in the bulk score sheet.");

        const entries = [];
        for (const row of rows) {
            const caText = (row.querySelector(".bulk-ca")?.value || "").trim();
            const examText = (row.querySelector(".bulk-exam")?.value || "").trim();
            if (!caText && !examText) continue;
            if (!caText || !examText) {
                return alert(`Complete both CA and exam scores for ${row.querySelector("td strong")?.textContent || "student"}.`);
            }
            const ca = Number(caText), exam = Number(examText);
            if (!Number.isFinite(ca) || ca < 0 || ca > 40 || !Number.isInteger(ca)) {
                return alert(`CA for ${row.querySelector("td strong")?.textContent || "student"} must be a whole number from 0 to 40.`);
            }
            if (!Number.isFinite(exam) || exam < 0 || exam > 60 || !Number.isInteger(exam)) {
                return alert(`Exam for ${row.querySelector("td strong")?.textContent || "student"} must be a whole number from 0 to 60.`);
            }
            entries.push({ reg: row.dataset.bulkReg, ca, exam });
        }

        if (!entries.length) return alert("Enter at least one student's scores.");

        const records = this.read(this.storageKey);
        const roster = this.rosterForClass();
        const gradeFor = total => total >= 75 ? "A" : total >= 65 ? "B" : total >= 50 ? "C" : total >= 40 ? "D" : "F";
        const recordedBy = (document.getElementById("recordedByInput")?.value || "").trim();

        entries.forEach(entry => {
            const student = roster.find(s => String(s.regNumber || "").toUpperCase() === entry.reg.toUpperCase());
            const key = this.recordKey(student?.class || app.selectedClass, entry.reg);
            const record = records[key] || {
                name: student?.name || "",
                reg: entry.reg,
                studentClass: app.formatClass(app.selectedClass),
                gender: student?.gender || "",
                yearJoined: student ? app.extractYearJoined(student) : "",
                recordedBy,
                term: CONFIG.currentTerm,
                session: CONFIG.getSession(),
                subjects: [],
                teacherComment: "",
                principalComment: "",
                resumptionDate: document.getElementById("resumptionDateValue")?.textContent || ""
            };

            const total = entry.ca + entry.exam;
            const score = { name: subject, ca: entry.ca, exam: entry.exam, total, grade: gradeFor(total), position: "" };
            const subjects = Array.isArray(record.subjects) ? [...record.subjects] : [];
            const idx = subjects.findIndex(s => String(s.name).toLowerCase() === subject.toLowerCase());
            if (idx >= 0) subjects[idx] = score;
            else subjects.push(score);

            record.subjects = subjects.map(s => ({ ...s, position: "" }));
            record.overallPosition = "";
            record.metrics = pdfGenerator.computeMetricsFromSubjects(subjects);
            record.updatedAt = new Date().toISOString();
            records[key] = record;
        });

        if (!this.write(this.storageKey, records)) return;

        // Require re-processing after bulk score edits
        this.setClassProcessingState({ processed: false, processedAt: null });

        this.renderRoster();
        this.renderBulkGrid();
        this.updateDashboard();
        scoreManager.refreshSubjectPositions();
        alert(`✓ ${entries.length} ${subject} score record(s) staged. Click 'Process Class Results' once all subjects and students are complete.`);
    },

    renderRoster() {
        const body = document.getElementById("rosterBody");
        if (!body || !app.selectedClass) return;

        const roster = this.rosterForClass();
        const savedMap = new Map(this.recordsForClass().map(r => [String(r.reg).toUpperCase(), r]));
        const processed = this.isClassProcessed();

        if (!roster.length) {
            body.innerHTML = '<tr><td colspan="6" class="empty-state">No registered students yet. Use the student selector and choose manual entry to add a result.</td></tr>';
        } else {
            body.innerHTML = roster.map(student => {
                const reg = String(student.regNumber || "");
                const result = savedMap.get(reg.toUpperCase());
                const avg = result?.metrics?.average ?? "—";
                const posDisplay = processed && result?.overallPosition
                    ? `<strong>${this.escape(result.overallPosition)}</strong>`
                    : `<span class="text-muted">${result ? "Pending" : "—"}</span>`;

                const metaParts = [
                    student.gender || "",
                    app.extractYearJoined(student) ? `Joined: ${app.extractYearJoined(student)}` : "",
                    result?.recordedBy ? `By: ${result.recordedBy}` : ""
                ].filter(Boolean).join(" · ");

                let status;
                if (!result) {
                    status = '<span class="status-pill"><i class="far fa-circle"></i> Not entered</span>';
                } else if (processed) {
                    status = '<span class="status-pill saved"><i class="fas fa-check-circle"></i> Processed</span>';
                } else {
                    status = '<span class="status-pill draft"><i class="fas fa-hourglass-half"></i> Staged</span>';
                }

                return `<tr>
                    <td><span class="student-cell">${this.escape(student.name || "Unnamed student")}</span><span class="student-sub">${this.escape(metaParts)}</span></td>
                    <td>${this.escape(reg || "—")}</td>
                    <td>${status}</td>
                    <td><strong>${this.escape(avg)}</strong></td>
                    <td>${posDisplay}</td>
                    <td><button type="button" class="btn btn-outline-brand btn-sm roster-open" data-reg="${this.escape(reg)}">Open student</button></td>
                </tr>`;
            }).join("");

            body.querySelectorAll(".roster-open").forEach(button => button.addEventListener("click", () => {
                const reg = button.dataset.reg;
                const select = document.getElementById("regNumberSelect");
                const option = select ? [...select.options].find(o => o.value === reg) : null;
                if (option && select) {
                    select.value = reg;
                    app.handleRegNumberChange({ target: select });
                } else if (select) {
                    select.value = "new_entry";
                    app.setManualMode(true);
                    const manualInput = document.getElementById("manualRegNumber");
                    if (manualInput) manualInput.value = reg;
                    const student = roster.find(s => String(s.regNumber) === reg);
                    const nameInput = document.getElementById("studentName");
                    const genderInput = document.getElementById("studentGender");
                    const yearInput = document.getElementById("studentYearJoined");
                    if (nameInput) nameInput.value = student?.name || "";
                    if (genderInput) genderInput.value = student?.gender || "";
                    if (yearInput) yearInput.value = student ? app.extractYearJoined(student) : "";
                }
                document.getElementById("studentName")?.scrollIntoView({ behavior: "smooth", block: "center" });
            }));
        }

        const label = document.getElementById("classCountLabel");
        if (label) label.textContent = `${roster.length} rostered student${roster.length === 1 ? "" : "s"}`;
    },

    updateDashboard() {
        const roster = this.rosterForClass();
        const records = this.recordsForClass();
        const averages = records.map(r => Number(r.metrics?.average)).filter(Number.isFinite);
        const mean = averages.length ? averages.reduce((a, b) => a + b, 0) / averages.length : null;
        const top = [...records].sort((a, b) => Number(b.metrics?.average || 0) - Number(a.metrics?.average || 0))[0];

        const elStudents = document.getElementById("statStudents");
        const elSaved = document.getElementById("statSaved");
        const elAvg = document.getElementById("statAverage");
        const elTop = document.getElementById("statTop");
        const elTopScore = document.getElementById("statTopScore");

        if (elStudents) elStudents.textContent = String(roster.length);
        if (elSaved) elSaved.textContent = String(records.length);
        if (elAvg) elAvg.textContent = mean === null ? "—" : `${mean.toFixed(1)}%`;
        if (elTop) elTop.textContent = top?.name || "—";
        if (elTopScore) {
            elTopScore.textContent = top ? `${Number(top.metrics?.average || 0).toFixed(1)}% average` : "No saved results yet";
        }

        this.renderSubjectAnalytics(records);
    },

    renderSubjectAnalytics(records) {
        const body = document.getElementById("subjectAnalyticsBody");
        if (!body) return;

        const bySubject = new Map();
        records.forEach(record => (record.subjects || []).forEach(subject => {
            if (subject.total === null || subject.total === undefined || !subject.name) return;
            const key = String(subject.name).trim();
            const val = Number(subject.total);
            if (!bySubject.has(key)) {
                bySubject.set(key, {
                    sum: 0,
                    count: 0,
                    passed: 0,
                    highest: val,
                    lowest: val,
                    grades: { A: 0, B: 0, C: 0, D: 0, F: 0 }
                });
            }
            const item = bySubject.get(key);
            item.sum += val;
            item.count++;
            if (val >= 40) item.passed++;
            if (val > item.highest) item.highest = val;
            if (val < item.lowest) item.lowest = val;
            const g = subject.grade || (val >= 75 ? "A" : val >= 65 ? "B" : val >= 50 ? "C" : val >= 40 ? "D" : "F");
            if (item.grades[g] !== undefined) item.grades[g]++;
        }));

        if (!bySubject.size) {
            body.innerHTML = '<tr><td colspan="6" class="empty-state">Save student results to see subject-level analysis.</td></tr>';
            return;
        }

        body.innerHTML = [...bySubject.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, data]) => {
            const average = data.sum / data.count;
            const passRate = (data.passed / data.count) * 100;
            const dist = `A:${data.grades.A} · B:${data.grades.B} · C:${data.grades.C} · D:${data.grades.D} · F:${data.grades.F}`;
            return `<tr>
                <td><strong>${this.escape(name)}</strong></td>
                <td>${data.count}</td>
                <td class="subject-average">${average.toFixed(1)}%</td>
                <td>${data.highest} / ${data.lowest}</td>
                <td>${passRate.toFixed(0)}%</td>
                <td><small class="text-muted">${dist}</small></td>
            </tr>`;
        }).join("");
    },

    escape(value) {
        return String(value ?? "").replace(/[&<>"']/g, ch => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"":"&quot;", "'": "&#39;"
        }[ch]));
    },

    downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    exportCSV() {
        if (!this.isClassProcessed()) {
            return alert("Process the class results first before exporting CSV.");
        }
        const records = this.recordsForClass();
        if (!records.length) return alert("There are no saved results for this class and term yet.");
        const posLookup = scoreManager.computeSubjectPositionMap(null, records);
        const rows = [["Student", "Registration Number", "Class", "Year Joined", "Term", "Overall Position", "Subject", "CA", "Exam", "Total", "Grade", "Subject Position", "Average"]];
        records.forEach(r => (r.subjects || []).forEach(s => rows.push([
            r.name, r.reg, r.studentClass, r.yearJoined || "", r.term, r.overallPosition || "", s.name, s.ca, s.exam, s.total, s.grade,
            s.position || scoreManager.getSubjectPosition(s.name, r.reg, posLookup),
            r.metrics?.average
        ])));
        const csv = rows.map(row => row.map(v => `"${String(v ?? "").replace(/"/g, "\"\"")}"`).join(",")).join("\r\n");
        this.downloadBlob(
            new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" }),
            `${app.formatClass(app.selectedClass)}_${CONFIG.currentTerm}_results.csv`.replace(/[^a-z0-9_.-]/gi, "_")
        );
    },

    async importBackup(file) {
        if (!file) return;
        try {
            const data = JSON.parse(await file.text());
            if (!data || data.app !== "Latter Glory Academy Result Manager" || data.version !== 2
                || typeof data.results !== "object" || typeof data.drafts !== "object") {
                throw new Error("This file is not a supported LGA result backup.");
            }

            const backupCreatedLabel = data.exportedAt
                ? this.formatTimestamp(data.exportedAt)
                : "Unknown date";

            if (!confirm(
                `Restore backup created on ${backupCreatedLabel}?\n\n` +
                `Existing records with matching term, class, and registration number will be updated.`
            )) return;

            const mergedResults = { ...this.read(this.storageKey), ...data.results };
            const mergedDrafts = { ...this.read(this.draftKey), ...data.drafts };
            if (!this.write(this.storageKey, mergedResults) || !this.write(this.draftKey, mergedDrafts)) {
                throw new Error("The browser could not store the restored backup. Check available storage.");
            }

            if (data.processingState && typeof data.processingState === "object") {
                const mergedProc = { ...this.read(this.processingKey), ...data.processingState };
                this.write(this.processingKey, mergedProc);
            }

            const restoredStamp = data.exportedAt || new Date().toISOString();
            this.saveWorkspaceMeta({
                lastBackupRestoredAt: restoredStamp,
                lastBackupFile: file.name
            });
            this.setBackupBadge(
                `Backup timestamp: ${backupCreatedLabel} (${file.name})`,
                "success"
            );

            this.syncProcessingUI();
            this.renderRoster();
            this.renderBulkGrid();
            this.updateDashboard();
            scoreManager.refreshSubjectPositions();
            alert(`Backup from ${backupCreatedLabel} restored successfully.`);
        } catch (error) {
            console.error("Backup restore failed:", error);
            alert(`Could not restore backup: ${error.message}`);
        } finally {
            const input = document.getElementById("backupFileInput");
            if (input) input.value = "";
        }
    },

    exportBackup() {
        const now = new Date();
        const exportedAt = now.toISOString();
        const classTag = app.selectedClass ? `${app.formatClass(app.selectedClass)}_` : "";

        const backup = {
            app: "Latter Glory Academy Result Manager",
            version: 2,
            exportedAt,
            exportedAtReadable: this.formatTimestamp(exportedAt),
            term: CONFIG.currentTerm,
            session: CONFIG.getSession(),
            processingState: this.read(this.processingKey),
            analyticsSnapshot: this.buildAnalyticsSnapshot(),
            results: this.read(this.storageKey),
            drafts: this.read(this.draftKey)
        };

        const fileName = `LGA_${classTag}backup_${this.fileTimestamp(now)}.json`.replace(/[^a-z0-9_.-]/gi, "_");
        this.downloadBlob(
            new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }),
            fileName
        );

        this.saveWorkspaceMeta({ lastBackupExportedAt: exportedAt });
        this.setBackupBadge(`Backup exported: ${this.formatTimestamp(exportedAt)}`, "success");
    },

    async exportStudentPDFPack() {
        if (!this.isClassProcessed()) {
            return alert("Process the class results first before downloading the student PDF pack.");
        }
        const records = this.recordsForClass();
        if (!records.length) return alert("There are no saved student results to package.");
        if (!window.JSZip || !window.jspdf?.jsPDF) {
            return alert("The PDF/ZIP libraries are unavailable. Check your internet connection and reload.");
        }

        const button = document.getElementById("batchPdfBtn");
        const oldText = button ? button.innerHTML : "";
        if (button) {
            button.disabled = true;
            button.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Preparing pack...';
        }

        const zip = new JSZip();
        const defaultResumption = document.getElementById("resumptionDateValue")?.textContent || "";

        try {
            for (let i = 0; i < records.length; i++) {
                const r = records[i];
                const rosterStudent = app.studentsDB.find(
                    s => String(s.regNumber || "").toUpperCase() === String(r.reg || "").toUpperCase()
                );
                const photoSrc = rosterStudent?.photo
                    ? `student_images/${encodeURIComponent(rosterStudent.photo).replace(/%2F/g, "/")}`
                    : "";

                const doc = await pdfGenerator.buildReportPDF({
                    name: r.name || "",
                    reg: r.reg || "",
                    studentClass: r.studentClass || app.formatClass(app.selectedClass),
                    gender: r.gender || "",
                    yearJoined: r.yearJoined || (rosterStudent ? app.extractYearJoined(rosterStudent) : ""),
                    overallPosition: r.overallPosition || "",
                    term: r.term || CONFIG.currentTerm,
                    session: r.session || CONFIG.getSession(),
                    subjects: r.subjects || [],
                    metrics: r.metrics,
                    teacherComment: r.teacherComment || "",
                    principalComment: r.principalComment || "",
                    resumptionDate: r.resumptionDate || defaultResumption,
                    photoSrc
                });

                const fileName = pdfGenerator.formatPdfFileName(r.name || `Student_${i + 1}`, r.term || CONFIG.currentTerm);
                zip.file(fileName, doc.output("arraybuffer"));

                if (button) {
                    button.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> ${i + 1}/${records.length} prepared`;
                }
            }

            const blob = await zip.generateAsync({ type: "blob" });
            this.downloadBlob(blob, `${app.formatClass(app.selectedClass)}_Student_Results.zip`.replace(/[^a-z0-9_.-]/gi, "_"));
        } catch (error) {
            console.error("Student PDF pack failed:", error);
            alert("The PDF pack could not be completed. Your saved results remain unchanged.");
        } finally {
            if (button) {
                button.disabled = false;
                button.innerHTML = oldText;
            }
        }
    },

    exportSummaryPDF() {
        if (!this.isClassProcessed()) {
            return alert("Process the class results first before creating a class summary PDF.");
        }
        const records = this.recordsForClass();
        if (!records.length) return alert("Save at least one student result before creating a class summary.");
        if (!window.jspdf?.jsPDF) return alert("PDF library is unavailable. Check your internet connection and reload.");

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        const PW = 297, PH = 210, ML = 14, MR = 14;
        const CW = PW - ML - MR;
        const red = [143, 21, 29];
        const dark = [33, 27, 28];
        const muted = [105, 95, 97];
        const lightLine = [226, 214, 216];
        const tintRow = [251, 244, 245];

        // Compute tie-aware overall positions & sort by rank
        const rankedByAvg = [...records].sort(
            (a, b) => Number(b.metrics?.average || 0) - Number(a.metrics?.average || 0)
        );
        let prevAvg = null;
        let currentRank = 0;
        const computedPosMap = new Map();
        rankedByAvg.forEach((rec, idx) => {
            const avgVal = Number(rec.metrics?.average || 0);
            if (prevAvg === null || avgVal < prevAvg) {
                currentRank = idx + 1;
                prevAvg = avgVal;
            }
            computedPosMap.set(String(rec.reg || "").trim().toUpperCase(), formatOrdinal(currentRank));
        });

        const sortedStudents = rankedByAvg.map((r, i) => ({
            ...r,
            resolvedPosition: r.overallPosition || computedPosMap.get(String(r.reg || "").trim().toUpperCase()) || formatOrdinal(i + 1)
        }));

        const averages = sortedStudents.map(r => Number(r.metrics?.average || 0));
        const classAvg = averages.length ? averages.reduce((a, b) => a + b, 0) / averages.length : 0;
        const passedCount = averages.filter(a => a >= 40).length;
        const classPassRate = averages.length ? (passedCount / averages.length) * 100 : 0;
        const totalDistinctions = sortedStudents.reduce((acc, r) => acc + Number(r.metrics?.distinctions ?? pdfGenerator.computeMetricsFromSubjects(r.subjects || []).distinctions ?? 0), 0);
        const atRiskList = sortedStudents.filter(r => Number(r.metrics?.average || 0) < 40);
        const top3 = sortedStudents.slice(0, 3);

        // Aggregate subject statistics including CA (40), Exam (60), Total (100), Pass Rate, High/Low, Grades
        const subjMap = new Map();
        sortedStudents.forEach(rec => {
            (rec.subjects || []).forEach(s => {
                if (!s || !s.name || s.total === null || s.total === undefined || s.total === "") return;
                const name = String(s.name).trim();
                const key = name.toLowerCase();
                const tot = Number(s.total);
                const ca = Number(s.ca ?? 0);
                const exam = Number(s.exam ?? 0);
                if (!Number.isFinite(tot)) return;

                if (!subjMap.has(key)) {
                    subjMap.set(key, {
                        name,
                        count: 0,
                        passed: 0,
                        sumTotal: 0,
                        sumCa: 0,
                        sumExam: 0,
                        highest: tot,
                        lowest: tot,
                        grades: { A: 0, B: 0, C: 0, D: 0, F: 0 }
                    });
                }
                const st = subjMap.get(key);
                st.count += 1;
                st.sumTotal += tot;
                if (Number.isFinite(ca)) st.sumCa += ca;
                if (Number.isFinite(exam)) st.sumExam += exam;
                if (tot >= 40) st.passed += 1;
                if (tot > st.highest) st.highest = tot;
                if (tot < st.lowest) st.lowest = tot;
                const g = s.grade || (tot >= 75 ? "A" : tot >= 65 ? "B" : tot >= 50 ? "C" : tot >= 40 ? "D" : "F");
                if (st.grades[g] !== undefined) st.grades[g] += 1;
            });
        });

        // Sort subjects from MOST PASSED to LEAST PASSED (tie-break by pass count, then mean average)
        const rankedSubjects = [...subjMap.values()].sort((a, b) => {
            const rateA = a.count ? (a.passed / a.count) * 100 : 0;
            const rateB = b.count ? (b.passed / b.count) * 100 : 0;
            if (rateB !== rateA) return rateB - rateA;
            if (b.passed !== a.passed) return b.passed - a.passed;
            const avgA = a.count ? a.sumTotal / a.count : 0;
            const avgB = b.count ? b.sumTotal / b.count : 0;
            return avgB - avgA;
        });

        const addPageHeader = (subtitleSuffix = "Broadsheet & Class Performance Summary") => {
            doc.setFillColor(...red);
            doc.rect(ML, 10, CW, 1.5, "F");
            doc.setTextColor(...red).setFont("helvetica", "bold").setFontSize(15);
            doc.text("LATTER GLORY ACADEMY", ML, 17);
            doc.setTextColor(...muted).setFont("helvetica", "italic").setFontSize(8.5);
            doc.text("Knowledge, Skill and Integrity", ML, 22);

            doc.setTextColor(...dark).setFont("helvetica", "bold").setFontSize(10.5);
            doc.text(`${app.formatClass(app.selectedClass)} — ${CONFIG.currentTerm} (${CONFIG.getSession()})`, PW - MR, 16.5, { align: "right" });
            doc.setTextColor(...muted).setFont("helvetica", "normal").setFontSize(8);
            const staffNote = CONFIG.activeStaff ? `  |  Staff: ${CONFIG.activeStaff}` : "";
            doc.text(`${subtitleSuffix}  |  Generated: ${new Date().toLocaleDateString()}${staffNote}`, PW - MR, 22, { align: "right" });

            doc.setDrawColor(...lightLine).setLineWidth(0.4);
            doc.line(ML, 25, PW - MR, 25);
        };

        const addPageFooter = (pageNum, totalPages) => {
            doc.setDrawColor(...lightLine).setLineWidth(0.3);
            doc.line(ML, PH - 12, PW - MR, PH - 12);
            doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...muted);
            doc.text("Latter Glory Academy Academic Analytics & Broadsheet  ·  Powered by PraixTech", ML, PH - 7.5);
            doc.text(`Page ${pageNum} of ${totalPages}`, PW - MR, PH - 7.5, { align: "right" });
        };

        // PAGE 1: Executive KPI Strip + Top Performers + Overall Class Position Broadsheet
        addPageHeader("Executive Broadsheet & Class Positions");

        const kpiY = 28, kpiH = 16;
        const kpis = [
            { label: "PROCESSED STUDENTS", val: String(sortedStudents.length) },
            { label: "CLASS MEAN AVERAGE", val: `${classAvg.toFixed(1)}%` },
            { label: "CLASS PASS RATE (>=40%)", val: `${classPassRate.toFixed(1)}%` },
            { label: "DISTINCTIONS (A GRADES)", val: String(totalDistinctions) },
            { label: "AT-RISK (<40% AVG)", val: String(atRiskList.length) }
        ];
        const kpiW = CW / kpis.length;
        kpis.forEach((k, idx) => {
            const x = ML + idx * kpiW;
            doc.setFillColor(...tintRow);
            doc.setDrawColor(...lightLine);
            doc.rect(x, kpiY, kpiW, kpiH, "FD");
            doc.setFont("helvetica", "bold").setFontSize(6.5).setTextColor(...muted);
            doc.text(k.label, x + kpiW / 2, kpiY + 5.5, { align: "center" });
            doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...red);
            doc.text(k.val, x + kpiW / 2, kpiY + 12.5, { align: "center" });
        });

        // Top 3 performers strip
        let y = kpiY + kpiH + 5;
        doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(...dark);
        doc.text("TOP PERFORMERS:", ML, y + 3.5);
        doc.setFont("helvetica", "normal").setFontSize(7.8).setTextColor(...muted);
        const topSummaryText = top3.map((t, idx) =>
            `${formatOrdinal(idx + 1)}: ${t.name} (${t.reg}) — ${Number(t.metrics?.average || 0).toFixed(1)}%`
        ).join("    |    ");
        doc.text(topSummaryText || "—", ML + 34, y + 3.5);

        y += 8;
        const bCols = [
            { label: "POS.", x: ML, w: 18, align: "center" },
            { label: "STUDENT NAME", x: ML + 18, w: 74, align: "left" },
            { label: "REG. NUMBER", x: ML + 92, w: 42, align: "left" },
            { label: "SUBJ.", x: ML + 134, w: 18, align: "center" },
            { label: "PASSED", x: ML + 152, w: 20, align: "center" },
            { label: "FAILED", x: ML + 172, w: 20, align: "center" },
            { label: "A's", x: ML + 192, w: 16, align: "center" },
            { label: "TOTAL", x: ML + 208, w: 22, align: "center" },
            { label: "AVERAGE", x: ML + 230, w: 22, align: "center" },
            { label: "STANDING / REMARK", x: ML + 252, w: 17, align: "center" }
        ];

        const drawBroadsheetHeader = (ty) => {
            doc.setFillColor(...red);
            doc.rect(ML, ty, CW, 7.5, "F");
            doc.setFont("helvetica", "bold").setFontSize(7.2).setTextColor(255, 255, 255);
            bCols.forEach(c => {
                const tx = c.align === "left" ? c.x + 2 : c.x + c.w / 2;
                doc.text(c.label, tx, ty + 5, { align: c.align === "left" ? "left" : "center" });
            });
            return ty + 7.5;
        };

        y = drawBroadsheetHeader(y);

        sortedStudents.forEach((r, i) => {
            if (y + 6.8 > PH - 16) {
                doc.addPage();
                addPageHeader("Executive Broadsheet (Continued)");
                y = drawBroadsheetHeader(29);
            }
            if (i % 2 === 1) {
                doc.setFillColor(...tintRow);
                doc.rect(ML, y, CW, 6.6, "F");
            }
            doc.setDrawColor(...lightLine).setLineWidth(0.2);
            doc.line(ML, y + 6.6, ML + CW, y + 6.6);

            const m = r.metrics || pdfGenerator.computeMetricsFromSubjects(r.subjects || []);
            const avgNum = Number(m.average || 0);
            const standing = avgNum >= 75 ? "Distinction" : avgNum >= 50 ? "Credit/Pass" : avgNum >= 40 ? "Pass" : "At-Risk";

            const rowVals = [
                String(r.resolvedPosition),
                String(r.name || "").slice(0, 38),
                String(r.reg || "").slice(0, 22),
                String(m.subjectsTaken ?? "—"),
                String(m.subjectsPassed ?? "—"),
                String(m.subjectsFailed ?? "—"),
                String(m.distinctions ?? 0),
                String(m.totalScore ?? "—"),
                `${avgNum.toFixed(1)}%`,
                standing
            ];

            rowVals.forEach((val, idx) => {
                const c = bCols[idx];
                const tx = c.align === "left" ? c.x + 2 : c.x + c.w / 2;
                doc.setFont("helvetica", (idx === 0 || idx === 8) ? "bold" : "normal");
                doc.setFontSize(7.4);
                doc.setTextColor(...(idx === 9 && avgNum < 40 ? [155, 21, 21] : dark));
                doc.text(val, tx, y + 4.5, { align: c.align === "left" ? "left" : "center" });
            });
            y += 6.6;
        });

        // PAGE 2: Subject Ranking (Most Passed -> Least Passed) + CA/Exam Breakdown + At-Risk Watchlist
        doc.addPage();
        addPageHeader("Subject Ranking (Most Passed to Least Passed) & CA/Exam Breakdown");

        y = 30;
        doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...red);
        doc.text("SUBJECT PERFORMANCE RANKING — ORDERED FROM MOST PASSED TO LEAST PASSED", ML, y);
        y += 4;

        const sCols = [
            { label: "RANK", x: ML, w: 16, align: "center" },
            { label: "SUBJECT", x: ML + 16, w: 62, align: "left" },
            { label: "PASSED / SAT", x: ML + 78, w: 26, align: "center" },
            { label: "PASS RATE", x: ML + 104, w: 24, align: "center" },
            { label: "MEAN CA (40)", x: ML + 128, w: 25, align: "center" },
            { label: "MEAN EXAM (60)", x: ML + 153, w: 27, align: "center" },
            { label: "AVG TOTAL", x: ML + 180, w: 24, align: "center" },
            { label: "HIGH / LOW", x: ML + 204, w: 26, align: "center" },
            { label: "GRADE DISTRIBUTION (A · B · C · D · F)", x: ML + 230, w: 39, align: "center" }
        ];

        doc.setFillColor(...red);
        doc.rect(ML, y, CW, 7.5, "F");
        doc.setFont("helvetica", "bold").setFontSize(7).setTextColor(255, 255, 255);
        sCols.forEach(c => {
            const tx = c.align === "left" ? c.x + 2 : c.x + c.w / 2;
            doc.text(c.label, tx, y + 5, { align: c.align === "left" ? "left" : "center" });
        });
        y += 7.5;

        rankedSubjects.forEach((st, idx) => {
            if (y + 6.8 > PH - 42) {
                doc.addPage();
                addPageHeader("Subject Ranking (Continued)");
                y = 30;
            }
            if (idx % 2 === 1) {
                doc.setFillColor(...tintRow);
                doc.rect(ML, y, CW, 6.6, "F");
            }
            doc.setDrawColor(...lightLine).setLineWidth(0.2);
            doc.line(ML, y + 6.6, ML + CW, y + 6.6);

            const passPct = st.count ? ((st.passed / st.count) * 100).toFixed(1) : "0.0";
            const meanCa = st.count ? (st.sumCa / st.count).toFixed(1) : "0.0";
            const meanExam = st.count ? (st.sumExam / st.count).toFixed(1) : "0.0";
            const meanTot = st.count ? (st.sumTotal / st.count).toFixed(1) : "0.0";
            const gradeStr = `A:${st.grades.A} · B:${st.grades.B} · C:${st.grades.C} · D:${st.grades.D} · F:${st.grades.F}`;

            const sVals = [
                formatOrdinal(idx + 1),
                st.name,
                `${st.passed} / ${st.count}`,
                `${passPct}%`,
                meanCa,
                meanExam,
                `${meanTot}%`,
                `${st.highest} / ${st.lowest}`,
                gradeStr
            ];

            sVals.forEach((val, cIdx) => {
                const c = sCols[cIdx];
                const tx = c.align === "left" ? c.x + 2 : c.x + c.w / 2;
                doc.setFont("helvetica", (cIdx === 0 || cIdx === 1 || cIdx === 3 || cIdx === 6) ? "bold" : "normal");
                doc.setFontSize(7.2);
                doc.setTextColor(...dark);
                doc.text(String(val), tx, y + 4.5, { align: c.align === "left" ? "left" : "center" });
            });
            y += 6.6;
        });

        // Academic Intervention / At-Risk Watchlist section
        y += 8;
        if (y + 22 < PH - 14) {
            doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(...red);
            doc.text("ACADEMIC INTERVENTION & AT-RISK WATCHLIST (< 40.0% AVERAGE)", ML, y);
            y += 5;
            doc.setFont("helvetica", "normal").setFontSize(7.8).setTextColor(...dark);
            if (!atRiskList.length) {
                doc.text("No students below the 40.0% threshold for this term.", ML, y);
            } else {
                const riskLine = atRiskList.map(r =>
                    `${r.name} (${r.reg} · ${r.resolvedPosition} Pos.) — Avg: ${Number(r.metrics?.average || 0).toFixed(1)}%`
                ).join("    |    ");
                const wrapped = doc.splitTextToSize(riskLine, CW);
                doc.text(wrapped, ML, y);
            }
        }

        const totalPages = doc.internal.getNumberOfPages();
        for (let p = 1; p <= totalPages; p++) {
            doc.setPage(p);
            addPageFooter(p, totalPages);
        }

        doc.save(`${app.formatClass(app.selectedClass)}_${CONFIG.currentTerm}_class_summary.pdf`.replace(/[^a-z0-9_.-]/gi, "_"));
    }};

// 6. DRIVE SYNC & CONNECTION HEALTH MONITOR
const driveSync = {
    setHealthPill(state, label, detailTitle = "") {
        const pill = document.getElementById("healthStatusPill");
        const text = document.getElementById("healthStatusText");
        if (!pill || !text) return;
        pill.classList.remove("is-healthy", "is-disconnected", "is-checking");
        pill.classList.add(state);
        text.textContent = label;
        if (detailTitle) pill.title = detailTitle;
    },

    async checkConnectionStatus(showFeedback = false) {
        driveSync.setHealthPill("is-checking", "Checking links...", "Checking data store and Google Drive bridge...");

        let localOk = false;
        try {
            const testKey = "__lga_health_test__";
            localStorage.setItem(testKey, "1");
            localStorage.removeItem(testKey);
            localOk = true;
        } catch (_) {
            localOk = false;
        }

        const url = (CONFIG.driveScriptUrl || "").trim();
        let driveOk = false;
        let driveReason = url ? "Checking Apps Script..." : "No Apps Script URL configured";

        if (url) {
            try {
                const tokenParam = CONFIG.driveSyncToken ? `&token=${encodeURIComponent(CONFIG.driveSyncToken)}` : "";
                const separator = url.includes("?") ? "&" : "?";
                const pingUrl = `${url}${separator}action=ping${tokenParam}`;
                const res = await fetch(pingUrl, { method: "GET", cache: "no-store" });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                if (data.status === "ok" || data.status === "success") {
                    driveOk = true;
                    driveReason = "Google Drive & Apps Script connected";
                } else {
                    driveReason = data.message || "Apps Script returned error";
                }
            } catch (err) {
                driveOk = false;
                driveReason = err.message || "Unable to reach Apps Script";
            }
        }

        const rosterCount = app.studentsDB.length;
        const dbSummary = localOk
            ? `Data Store Ready (${rosterCount} roster)`
            : "Data Store Unavailable";

        if (localOk && driveOk) {
            driveSync.setHealthPill(
                "is-healthy",
                "DB & Drive Connected",
                `1. ${dbSummary} · 2. ${driveReason} (Click to refresh)`
            );
            if (showFeedback) alert(`✓ All systems connected\n\n1. ${dbSummary}\n2. ${driveReason}`);
        } else {
            const issues = [];
            if (!localOk) issues.push("Local data storage blocked");
            if (!driveOk) issues.push(`Drive/Apps Script: ${driveReason}`);
            driveSync.setHealthPill(
                "is-disconnected",
                driveOk ? "Data Check Alert" : "Drive Disconnected",
                `1. ${dbSummary} · 2. ${driveReason} (Click to re-check)`
            );
            if (showFeedback) {
                alert(`Connection Status Check:\n\n• 1. Data & Roster: ${dbSummary}\n• 2. Google Drive & Apps Script: ${driveReason}\n\n${issues.join("\n")}`);
            }
        }
    },

    async syncClass() {
        if (!classRecords.isClassProcessed()) {
            alert("Process the class results first before syncing to Google Drive.");
            return;
        }
        const url = (CONFIG.driveScriptUrl || "").trim();
        if (!url) {
            alert("Google Drive sync URL is not configured in script.js.");
            return;
        }

        const records = classRecords.recordsForClass();
        if (!records.length) {
            alert("There are no saved results for this class and term yet.");
            return;
        }

        const btn = document.getElementById("syncDriveBtn");
        const statusEl = document.getElementById("driveSyncStatus");
        const origHTML = btn ? btn.innerHTML : "";

        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Syncing...';
        }
        if (statusEl) {
            statusEl.className = "sync-status syncing";
            statusEl.innerHTML = '<i class="fas fa-sync fa-spin me-1"></i> Sending processed records & analytics...';
        }

        const analyticsSnapshot = classRecords.buildAnalyticsSnapshot();
        const classLabel = app.formatClass(app.selectedClass);

        const payload = {
            token: CONFIG.driveSyncToken || "",
            session: CONFIG.getSession(),
            term: CONFIG.currentTerm,
            class: classLabel,
            syncedAt: new Date().toISOString(),
            analytics: analyticsSnapshot.classes[classLabel] || null,
            records: records.map(r => ({
                reg: r.reg,
                name: r.name,
                studentClass: r.studentClass,
                gender: r.gender || "",
                yearJoined: r.yearJoined || "",
                overallPosition: r.overallPosition || "",
                average: r.metrics?.average ?? "",
                subjects: (r.subjects || []).map(s => ({
                    name: s.name,
                    ca: s.ca,
                    exam: s.exam,
                    total: s.total,
                    grade: s.grade,
                    position: s.position || ""
                }))
            }))
        };

        try {
            const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify(payload)
            });
            if (!res.ok) throw new Error("Server responded with HTTP " + res.status);
            const data = await res.json();

            if (data.status === "success") {
                const ts = new Date().toLocaleString("en-GB", {
                    day: "2-digit", month: "short", year: "numeric",
                    hour: "2-digit", minute: "2-digit", second: "2-digit"
                });
                const summaryLabel = `Synced ${records.length} student(s) & analytics · ${ts}`;
                if (statusEl) {
                    statusEl.className = "sync-status success";
                    statusEl.innerHTML = `<i class="fas fa-check-circle me-1"></i> ${classRecords.escape(summaryLabel)}`;
                }
                classRecords.saveWorkspaceMeta({ lastDriveAction: summaryLabel });
                driveSync.checkConnectionStatus(false);
                alert(`✓ ${data.message}\n\nBoth LGA_Academic_Records and LGA_Management_Analytics have been updated.`);
            } else {
                throw new Error(data.message || "Unknown server error");
            }
        } catch (err) {
            console.error("[Drive Sync] Failed:", err);
            if (statusEl) {
                statusEl.className = "sync-status error";
                statusEl.innerHTML = '<i class="fas fa-exclamation-circle me-1"></i> Sync failed — results are safe locally';
            }
            driveSync.checkConnectionStatus(false);
            alert(`Drive sync failed: ${err.message}\n\nYour local results are safe. Check your connection and Apps Script deployment.`);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = origHTML;
            }
        }
    },

    async pullFromDrive() {
        if (classRecords.isClassLocked()) {
            alert("This class is Approved & Locked by the Principal. Unlock it before pulling remote records.");
            return;
        }
        const url = (CONFIG.driveScriptUrl || "").trim();
        if (!url) {
            alert("Google Drive URL is not configured in script.js.");
            return;
        }
        if (!app.selectedClass) {
            alert("Select a class first before pulling records from Google Drive.");
            return;
        }

        const pullBtn = document.getElementById("pullDriveBtn");
        const syncBtn = document.getElementById("syncDriveBtn");
        const statusEl = document.getElementById("driveSyncStatus");
        const origPullHTML = pullBtn ? pullBtn.innerHTML : "";

        if (pullBtn) {
            pullBtn.disabled = true;
            pullBtn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Pulling...';
        }
        if (syncBtn) syncBtn.disabled = true;
        if (statusEl) {
            statusEl.className = "sync-status syncing";
            statusEl.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Pulling from Google Drive...';
        }

        try {
            const clsParam = encodeURIComponent(app.formatClass(app.selectedClass));
            const termParam = encodeURIComponent(CONFIG.currentTerm);
            const tokenParam = CONFIG.driveSyncToken ? `&token=${encodeURIComponent(CONFIG.driveSyncToken)}` : "";
            const separator = url.includes("?") ? "&" : "?";
            const pullUrl = `${url}${separator}action=pull&class=${clsParam}&term=${termParam}${tokenParam}`;

            const res = await fetch(pullUrl, { method: "GET", cache: "no-store" });
            if (!res.ok) throw new Error("Server responded with HTTP " + res.status);
            const data = await res.json();

            if (data.status !== "success") {
                throw new Error(data.message || "Could not pull records from Google Sheets.");
            }

            const pulledRecords = Array.isArray(data.records) ? data.records : [];
            const allLocal = classRecords.read(classRecords.storageKey);
            let mergedCount = 0;

            pulledRecords.forEach(item => {
                if (!item || !item.reg || !item.name) return;
                const studentClass = app.formatClass(item.studentClass || app.selectedClass);
                const term = item.term || CONFIG.currentTerm;
                const key = `${term}::${app.normalizeClass(studentClass)}::${String(item.reg).trim().toUpperCase()}`;

                const subjects = (item.subjects || []).map(s => {
                    const ca = s.ca !== null && s.ca !== undefined && s.ca !== "" ? Number(s.ca) : null;
                    const exam = s.exam !== null && s.exam !== undefined && s.exam !== "" ? Number(s.exam) : null;
                    const total = s.total !== null && s.total !== undefined && s.total !== ""
                        ? Number(s.total)
                        : (ca !== null || exam !== null ? Math.min(100, (ca || 0) + (exam || 0)) : null);
                    const grade = s.grade || (total !== null
                        ? (total >= 75 ? "A" : total >= 65 ? "B" : total >= 50 ? "C" : total >= 40 ? "D" : "F")
                        : "");
                    return {
                        name: s.name,
                        ca,
                        exam,
                        total,
                        grade,
                        position: ""
                    };
                });

                allLocal[key] = {
                    name: item.name,
                    reg: String(item.reg).trim(),
                    studentClass,
                    gender: item.gender || "",
                    yearJoined: item.yearJoined || "",
                    overallPosition: "",
                    term,
                    session: item.session || CONFIG.getSession(),
                    subjects,
                    metrics: pdfGenerator.computeMetricsFromSubjects(subjects),
                    teacherComment: allLocal[key]?.teacherComment || "",
                    principalComment: allLocal[key]?.principalComment || "",
                    resumptionDate: allLocal[key]?.resumptionDate || (document.getElementById("resumptionDateValue")?.textContent || ""),
                    updatedAt: item.updatedAt || new Date().toISOString()
                };
                mergedCount++;
            });

            classRecords.write(classRecords.storageKey, allLocal);
            classRecords.setClassProcessingState({ processed: false, processedAt: null });
            classRecords.renderRoster();
            classRecords.renderBulkGrid();
            classRecords.updateDashboard();

            const activeReg = app.getRegNumber();
            if (activeReg) {
                const activeKey = classRecords.recordKey(app.selectedClass, activeReg);
                if (allLocal[activeKey]) {
                    classRecords.applyRecordToForm(allLocal[activeKey]);
                }
            }
            scoreManager.refreshSubjectPositions();

            const ts = new Date().toLocaleString("en-GB", {
                day: "2-digit", month: "short", year: "numeric",
                hour: "2-digit", minute: "2-digit", second: "2-digit"
            });
            const pullLabel = `Pulled ${mergedCount} record(s) · ${ts}`;
            if (statusEl) {
                statusEl.className = "sync-status success";
                statusEl.innerHTML = `<i class="fas fa-cloud-download-alt me-1"></i> ${classRecords.escape(pullLabel)}`;
            }
            classRecords.saveWorkspaceMeta({ lastDriveAction: pullLabel });
            driveSync.checkConnectionStatus(false);
            alert(`✓ Pulled ${mergedCount} student record(s) for ${app.formatClass(app.selectedClass)}.\n\nClick 'Process Class Results' to compute positions and unlock exports.`);
        } catch (err) {
            console.error("[Drive Pull] Failed:", err);
            if (statusEl) {
                statusEl.className = "sync-status error";
                statusEl.innerHTML = '<i class="fas fa-exclamation-circle me-1"></i> Pull failed — local data untouched';
            }
            driveSync.checkConnectionStatus(false);
            alert(`Pull from Drive failed: ${err.message}`);
        } finally {
            if (pullBtn) {
                pullBtn.disabled = false;
                pullBtn.innerHTML = origPullHTML;
            }
            if (syncBtn) syncBtn.disabled = false;
        }
    }
};

document.addEventListener("DOMContentLoaded", app.init);
