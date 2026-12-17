# Wizard simulator (instructor save path)

Runs the **deployed** front end (`Index.html` + `I18n.html`) in headless Chromium with
`google.script.run` mocked, and runs the **deployed** server code (`App.gs`, `Config.gs`)
in a Node `vm` with stubbed Apps Script services. It clicks through
home -> "แก้ไข/ยืนยัน" -> Wizard -> "บันทึก" and prints what the page sent and whether
the real `sanitizeExamPayload_` accepted it. It never touches a real sheet or account.

Data is fictional (one course code, a placeholder instructor address).

## Run

Export the Apps Script project files (not stored in this repo) to a folder, e.g. with
`clasp pull`, then:

```bash
cd e-exam-patch/tools/wizard-sim
EEXAM_GAS_DIR=~/eexam-gas OUT_DIR=/tmp/wizard-sim NODE_PATH=$(npm root -g) node wizard-sim.js before
EEXAM_GAS_DIR=~/eexam-gas OUT_DIR=/tmp/wizard-sim NODE_PATH=$(npm root -g) node wizard-sim.js after
```

`before` = the sheet cell holds the text `20/01/2027` (reproduces
"รูปแบบวันหรือเวลาไม่ถูกต้อง (requestedExamDate)"); `after` = the cell is a real date (saves OK).
Needs `playwright` resolvable via `NODE_PATH`. Screenshots and a JSON log go to `OUT_DIR`.
To try another case, edit the `row` fixture at the top of `wizard-sim.js`.
