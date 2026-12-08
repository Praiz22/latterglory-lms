/**
 * LATTER GLORY ACADEMY — GOOGLE APPS SCRIPT TWO-WAY SYNC & MANAGEMENT ANALYTICS BRIDGE
 * Deploy as Web App: Execute as "Me", Who has access "Anyone"
 *
 * Tabs managed automatically:
 * 1. LGA_Academic_Records      (Student subject-level scores & positions)
 * 2. LGA_Management_Analytics  (Class averages, pass rates, top performers, grade distributions)
 */

const SHEET_ID = '15l9OkIqS5a0pt2MrBtHtv1pgQB4Ya9nDc0ctaTGRH3o';
const RECORDS_SHEET_NAME = 'LGA_Academic_Records';
const ANALYTICS_SHEET_NAME = 'LGA_Management_Analytics';
const SYNC_TOKEN = '1fa84d45-d40f-4f22-9878-99dc2001732c7c60efb9-0d4f-43a6-8ca9-f8e4bf55cd47';

const RECORDS_HEADERS = [
    'Student ID',
    'Student Name',
    'Class',
    'Gender',
    'Year Joined',
    'Session',
    'Term',
    'Subject',
    'CA (40)',
    'Exam (60)',
    'Total (100)',
    'Grade',
    'Subject Position',
    'Overall Class Position',
    'Last Updated'
];

const ANALYTICS_HEADERS = [
    'Session',
    'Term',
    'Class',
    'Processed Students',
    'Class Average (%)',
    'Class Pass Rate (%)',
    'Top Performer',
    'Top Average (%)',
    'At-Risk Students (<40%)',
    'Subject Breakdown (Avg / Pass% / A-F)',
    'Last Synced'
];

function jsonResponse(obj) {
    return ContentService
        .createTextOutput(JSON.stringify(obj))
        .setMimeType(ContentService.MimeType.JSON);
}

function normalizeKeyPart(val) {
    return String(val === null || val === undefined ? '' : val)
        .trim()
        .toUpperCase()
        .replace(/\s+/g, ' ');
}

function normalizeClassKey(val) {
    return String(val === null || val === undefined ? '' : val)
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '');
}

function deriveSession(termText, fallbackSession) {
    if (fallbackSession && String(fallbackSession).trim()) {
        return String(fallbackSession).trim();
    }
    const match = String(termText || '').match(/\d{4}\s*\/\s*\d{4}/);
    return match ? match[0].replace(/\s+/g, '') : '';
}

function isAuthorized(providedToken) {
    if (!SYNC_TOKEN) return true;
    return String(providedToken || '').trim() === String(SYNC_TOKEN).trim();
}

function ensureSheetWithHeaders(ss, sheetName, headers) {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
        sheet = ss.insertSheet(sheetName);
    }

    if (sheet.getLastRow() === 0) {
        sheet.appendRow(headers);
    } else {
        const currentHeaders = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
        const matches = headers.every(function(h, idx) {
            return String(currentHeaders[idx] || '').trim() === h;
        });
        if (!matches) {
            sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
        }
    }

    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange
        .setBackground('#8f151d')
        .setFontColor('#ffffff')
        .setFontWeight('bold')
        .setFontSize(10);
    sheet.setFrozenRows(1);
    return sheet;
}

function upsertManagementAnalytics(ss, session, term, className, analytics, syncedAt) {
    if (!analytics || typeof analytics !== 'object') return;
    const sheet = ensureSheetWithHeaders(ss, ANALYTICS_SHEET_NAME, ANALYTICS_HEADERS);
    const lastRow = sheet.getLastRow();
    let targetRow = 0;

    const targetKey = [
        normalizeKeyPart(term),
        normalizeClassKey(className)
    ].join('||');

    if (lastRow > 1) {
        const rows = sheet.getRange(2, 1, lastRow - 1, ANALYTICS_HEADERS.length).getValues();
        for (let i = 0; i < rows.length; i++) {
            const rowKey = [
                normalizeKeyPart(rows[i][1]),
                normalizeClassKey(rows[i][2])
            ].join('||');
            if (rowKey === targetKey) {
                targetRow = i + 2;
                break;
            }
        }
    }

    const topName = analytics.topPerformer
        ? (analytics.topPerformer.name + ' (' + analytics.topPerformer.reg + ')')
        : '—';
    const topAvg = analytics.topPerformer ? analytics.topPerformer.average : '';

    const subjectSummary = Array.isArray(analytics.subjects)
        ? analytics.subjects.map(function(s) {
            const g = s.grades || {};
            const dist = 'A:' + (g.A || 0) + ',B:' + (g.B || 0) + ',C:' + (g.C || 0) + ',D:' + (g.D || 0) + ',F:' + (g.F || 0);
            return s.subject + ' [Avg:' + s.average + '%, Pass:' + s.passRate + '%, ' + dist + ']';
        }).join(' | ')
        : '';

    const rowValues = [
        session,
        term,
        className,
        analytics.savedStudents || 0,
        analytics.classAverage !== null && analytics.classAverage !== undefined ? analytics.classAverage : '',
        analytics.classPassRate !== null && analytics.classPassRate !== undefined ? analytics.classPassRate : '',
        topName,
        topAvg,
        analytics.atRiskCount || 0,
        subjectSummary,
        syncedAt
    ];

    if (targetRow > 0) {
        sheet.getRange(targetRow, 1, 1, ANALYTICS_HEADERS.length).setValues([rowValues]);
    } else {
        sheet.appendRow(rowValues);
    }
    sheet.autoResizeColumns(1, ANALYTICS_HEADERS.length);
}

function doGet(e) {
    try {
        const params = (e && e.parameter) ? e.parameter : {};
        const action = String(params.action || 'ping').trim().toLowerCase();

        if (!isAuthorized(params.token)) {
            return jsonResponse({ status: 'error', message: 'Unauthorized sync token.' });
        }

        const ss = SpreadsheetApp.openById(SHEET_ID);
        const sheet = ensureSheetWithHeaders(ss, RECORDS_SHEET_NAME, RECORDS_HEADERS);

        if (action === 'ping') {
            return jsonResponse({
                status: 'ok',
                service: 'Latter Glory Academy Two-Way Sync & Analytics',
                spreadsheetName: ss.getName(),
                sheetName: sheet.getName(),
                timestamp: new Date().toISOString()
            });
        }

        if (action === 'pull') {
            const targetClass = normalizeClassKey(params.class || '');
            const targetTerm = normalizeKeyPart(params.term || '');
            const lastRow = sheet.getLastRow();

            if (lastRow <= 1) {
                return jsonResponse({
                    status: 'success',
                    records: [],
                    count: 0,
                    message: 'No synced records found yet.'
                });
            }

            const rows = sheet.getRange(2, 1, lastRow - 1, RECORDS_HEADERS.length).getValues();
            const studentsMap = {};

            rows.forEach(function(row) {
                const studentId = String(row[0] || '').trim();
                const studentName = String(row[1] || '').trim();
                const studentClass = String(row[2] || '').trim();
                const gender = String(row[3] || '').trim();
                const yearJoined = String(row[4] || '').trim();
                const session = String(row[5] || '').trim();
                const term = String(row[6] || '').trim();
                const subjectName = String(row[7] || '').trim();
                const ca = row[8];
                const exam = row[9];
                const total = row[10];
                const grade = String(row[11] || '').trim();
                const subjectPosition = String(row[12] || '').trim();
                const overallPosition = String(row[13] || '').trim();
                const updatedAt = String(row[14] || '').trim();

                if (!studentId || !studentName || !subjectName) return;
                if (targetClass && normalizeClassKey(studentClass) !== targetClass) return;
                if (targetTerm && normalizeKeyPart(term) !== targetTerm) return;

                const studentKey = normalizeKeyPart(studentId) + '||' + normalizeKeyPart(term);
                if (!studentsMap[studentKey]) {
                    studentsMap[studentKey] = {
                        reg: studentId,
                        name: studentName,
                        studentClass: studentClass,
                        gender: gender,
                        yearJoined: yearJoined,
                        session: session,
                        term: term,
                        overallPosition: overallPosition,
                        updatedAt: updatedAt,
                        subjects: []
                    };
                }

                studentsMap[studentKey].subjects.push({
                    name: subjectName,
                    ca: (ca !== '' && ca !== null && ca !== undefined) ? Number(ca) : null,
                    exam: (exam !== '' && exam !== null && exam !== undefined) ? Number(exam) : null,
                    total: (total !== '' && total !== null && total !== undefined) ? Number(total) : null,
                    grade: grade,
                    position: subjectPosition
                });
            });

            const records = Object.keys(studentsMap).map(function(k) {
                return studentsMap[k];
            });

            return jsonResponse({
                status: 'success',
                records: records,
                count: records.length,
                message: 'Pulled ' + records.length + ' student record(s).'
            });
        }

        return jsonResponse({ status: 'error', message: 'Unknown action: ' + action });
    } catch (err) {
        Logger.log('LGA doGet Error: ' + err.toString());
        return jsonResponse({
            status: 'error',
            message: err && err.message ? err.message : String(err)
        });
    }
}

function doPost(e) {
    try {
        if (!e || !e.postData || !e.postData.contents) {
            return jsonResponse({ status: 'error', message: 'Empty request body.' });
        }

        const payload = JSON.parse(e.postData.contents);
        if (!isAuthorized(payload.token)) {
            return jsonResponse({ status: 'error', message: 'Unauthorized sync token.' });
        }

        const records = Array.isArray(payload.records) ? payload.records : [];
        const defaultTerm = String(payload.term || '').trim();
        const defaultSession = String(payload.session || '').trim();
        const defaultClass = String(payload.class || '').trim();

        const ss = SpreadsheetApp.openById(SHEET_ID);
        const sheet = ensureSheetWithHeaders(ss, RECORDS_SHEET_NAME, RECORDS_HEADERS);

        const existingLastRow = sheet.getLastRow();
        const rowIndexByKey = {};

        if (existingLastRow > 1) {
            const existingValues = sheet.getRange(2, 1, existingLastRow - 1, RECORDS_HEADERS.length).getValues();
            existingValues.forEach(function(row, idx) {
                const key = [
                    normalizeKeyPart(row[0]),
                    normalizeKeyPart(row[6]),
                    normalizeKeyPart(row[7])
                ].join('||');
                if (row[0] && row[6] && row[7]) {
                    rowIndexByKey[key] = idx + 2;
                }
            });
        }

        const now = payload.syncedAt || new Date().toISOString();
        let inserted = 0;
        let updated = 0;
        const newRows = [];

        records.forEach(function(record) {
            if (!record || typeof record !== 'object') return;

            const studentId = String(record.reg || record.regNumber || '').trim();
            const studentName = String(record.name || '').trim();
            const studentClass = String(record.studentClass || record.class || defaultClass || '').trim();
            const gender = String(record.gender || '').trim();
            const yearJoined = record.yearJoined !== undefined && record.yearJoined !== null
                ? String(record.yearJoined).trim()
                : '';
            const overallPosition = String(record.overallPosition || '').trim();
            const term = String(record.term || defaultTerm || '').trim();
            const session = deriveSession(term, record.session || defaultSession);
            const updatedAt = String(record.updatedAt || now);

            if (!studentId || !studentName) return;

            const subjectList = Array.isArray(record.subjects)
                ? record.subjects
                : (record.subject ? [{
                    name: record.subject,
                    ca: record.ca,
                    exam: record.exam,
                    total: record.total,
                    grade: record.grade,
                    position: record.position
                }] : []);

            subjectList.forEach(function(subj) {
                if (!subj || typeof subj !== 'object') return;
                const subjectName = String(subj.name || subj.subject || '').trim();
                if (!subjectName) return;

                const ca = (subj.ca !== null && subj.ca !== undefined && subj.ca !== '') ? subj.ca : '';
                const exam = (subj.exam !== null && subj.exam !== undefined && subj.exam !== '') ? subj.exam : '';
                const total = (subj.total !== null && subj.total !== undefined && subj.total !== '') ? subj.total : '';
                const grade = String(subj.grade || '').trim();
                const subjPos = String(subj.position || '').trim();

                const rowData = [
                    studentId,
                    studentName,
                    studentClass,
                    gender,
                    yearJoined,
                    session,
                    term,
                    subjectName,
                    ca,
                    exam,
                    total,
                    grade,
                    subjPos,
                    overallPosition,
                    updatedAt
                ];

                const key = [
                    normalizeKeyPart(studentId),
                    normalizeKeyPart(term),
                    normalizeKeyPart(subjectName)
                ].join('||');

                if (rowIndexByKey[key]) {
                    sheet.getRange(rowIndexByKey[key], 1, 1, RECORDS_HEADERS.length).setValues([rowData]);
                    updated++;
                } else {
                    newRows.push(rowData);
                    rowIndexByKey[key] = existingLastRow + newRows.length;
                    inserted++;
                }
            });
        });

        if (newRows.length > 0) {
            sheet.getRange(existingLastRow + 1, 1, newRows.length, RECORDS_HEADERS.length).setValues(newRows);
        }

        if ((inserted + updated) > 0) {
            sheet.autoResizeColumns(1, RECORDS_HEADERS.length);
        }

        if (payload.analytics) {
            upsertManagementAnalytics(
                ss,
                deriveSession(defaultTerm, defaultSession),
                defaultTerm,
                defaultClass,
                payload.analytics,
                now
            );
        }

        return jsonResponse({
            status: 'success',
            message: 'Sync complete: ' + inserted + ' new, ' + updated + ' updated.',
            inserted: inserted,
            updated: updated,
            totalProcessed: inserted + updated
        });
    } catch (err) {
        Logger.log('LGA Sync Error: ' + err.toString());
        return jsonResponse({
            status: 'error',
            message: err && err.message ? err.message : String(err)
        });
    }
}

function testConnection() {
    try {
        const ss = SpreadsheetApp.openById(SHEET_ID);
        const recSheet = ensureSheetWithHeaders(ss, RECORDS_SHEET_NAME, RECORDS_HEADERS);
        const anaSheet = ensureSheetWithHeaders(ss, ANALYTICS_SHEET_NAME, ANALYTICS_HEADERS);
        Logger.log('Connected to: ' + ss.getName() + ' | Tabs: ' + recSheet.getName() + ', ' + anaSheet.getName());
    } catch (err) {
        Logger.log('Connection failed: ' + err.toString());
    }
}
