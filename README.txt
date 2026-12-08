LATTER GLORY ACADEMY — RESULT MANAGEMENT UPGRADE
Vanilla HTML + CSS + JavaScript + Bootstrap. No framework migration.

FILES
- index.html
- style.css
- script.js
- students.json
- README.txt

WHAT'S INCLUDED
- Existing individual student result form and branded PDF report flow retained.
- SSS 3 remains available in the class selector. No SSS 3 student records were invented.
- Responsive dashboard with roster, saved-result status, class average and top performer.
- Bulk subject score sheet: enter one subject's CA and exam marks for multiple students in one pass; validates all entered scores and merges them with existing saved subjects.
- One-click student selection from the class roster.
- Offline-first local result records and automatic draft saving in the current browser.
- Draft recovery prompt when a student is selected again.
- Result records load back into the form for editing.
- Export class results to CSV.
- Export and restore JSON backups.
- Download a class performance summary PDF with average-based ranking and subject-level average/pass-rate analytics.
- Generate a ZIP containing the saved individual student PDF reports.
- CA validation: 0–40; Exam validation: 0–60; duplicate/incomplete subjects are blocked.
- Mobile layouts, touch-friendly controls, horizontally scrollable data tables, and reduced-motion support.
- Existing student roster retained. Keep student_images/ and the Latter Glory logo file beside the app.

IMPORTANT LIMITATIONS / SAFETY
1. Browser localStorage is device/browser-specific. Data is NOT automatically shared with other staff or devices. Export backups frequently.
2. The admin key is still client-side in script.js. A front-end password is not secure authentication. Do not publish this system for public access or treat it as protected records until a server-side authentication and database layer is connected.
3. A secure Supabase/backend connection cannot be safely configured without the academy's project URL, anon key, table schema, and Row Level Security policies. No credentials or database structure were fabricated. The existing optional CONFIG.apiUrl hook is not a substitute for authentication or database security.
4. Update CONFIG.currentTerm and CONFIG.resumptionDate in script.js before issuing current reports. The carried-over values are from the earlier version and may be outdated.
5. jsPDF and JSZip are loaded from CDNs, so PDF and ZIP generation require an internet connection. The form and local records can still work offline after the libraries have been cached by the browser.
6. Keep class-support.js only if it exists in your original deployment. It was not part of the supplied files.
7. This is a tested upgrade, not a guarantee of zero defects on every device/browser. Test with copied/sample data first, then keep the original project and a fresh backup until you confirm the workflow.

DEPLOYMENT
Upload the contents of this folder to the same static host as the previous app. Preserve the student_images folder and logo image in the same relative locations. Do not overwrite your only working copy; deploy this as a separate preview first.
