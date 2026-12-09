# DermaScope — Page-by-Page & Tab-by-Tab Breakdown

---

## 1. Login / Register Page (`/login`, `/register`)
- **Sign In / Login tab**
  - Email input
  - Password input
  - Sign In button
- **Register tab**
  - Full name / Clinician details
  - Email input
  - Password input
  - Register button

---

## 2. Main Clinical Workspace (`/dashboard`, `/cases/new`, `/cases/:caseId`)

### 2A. Image & Patient Workspace (Left / Top Panel)
- **Image Upload & Controls**
  - `Upload image`
  - `Remove`
  - `New analysis`
- **Image View Switcher**
  - `Original photo`
  - `Selected crop`
  - `AI View (224 × 224)` + `Margin alert` (when clipping > 0.5%)
- **ROI Selection Tools**
  - Rectangle selection
  - Freehand selection
  - Zoom control
- **Patient Metadata Fields**
  - `Patient name`
  - `Patient ID`
  - `Age (years)`
  - `Gender` (`Male` / `Female`)
  - `Lesion location` (`site`)
- **Run Actions**
  - `Start classification` / `Re-run classification`
  - `Cancel` (visible while classification is running)

---

### 2B. Classification Tab (Analysis Inspector)
- **Leading Prediction**
  - Top predicted class name & category (`Malignant`, `Benign`, `Premalignant`, `Inflammatory`)
  - Confidence / probability score
- **All 11-Class Scores**
  - `MEL` (Melanoma)
  - `BCC` (Basal Cell Carcinoma)
  - `SCCKA` (Squamous Cell Carcinoma / KA)
  - `NV` (Melanocytic Nevus)
  - `BKL` (Benign Keratosis)
  - `AKIEC` (Actinic Keratosis / Bowen Disease)
  - `DF` (Dermatofibroma)
  - `VASC` (Vascular Lesion)
  - `INF` (Inflammatory / Dermatitis)
  - `BEN_OTH` (Other Benign Cutaneous Lesion)
  - `MAL_OTH` (Other Rare Malignancy)
- **Model Provenance**
  - Model version (`e55-multiscale-c769f025f83f3f0f`)
  - Ensemble count (`5` folds)
  - Input policy (`single_dermoscopic_duplicated`) & TTA status

---

### 2C. XAI Tab (Analysis Inspector)
- **Controls**
  - `Target class` selector (all 11 classes)
  - `Explain with AttnLRP` button
  - `Cancel` button (visible while computing)
- **Attribution Visualization**
  - `Overlay` view
  - `Positive/Negative` view (Red = increases score `+`, Blue = decreases score `−`)
  - `Absolute magnitude` view
  - `Original (224×224)` view
  - `Overlay opacity` slider (`10% – 100%`)
  - Runtime display (`elapsed_ms`)
- **Metadata Sensitivity (Shapley Values)**
  - Baseline class logit (neutral metadata)
  - Full logit (with patient metadata)
  - Diverging zero-point bar chart for `age`, `sex`, and `site`
  - Plain-English clinician interpretation bullet per feature
- **Numerical XAI Evaluation (Current Image)**
  - `Run numerical evaluation` / `Re-run numerical evaluation` button
  - `Cancel evaluation` button (visible while running)
  - `Replacement baseline` selector (`Blurred input` / `Mid-gray`)
  - **Deletion Curve** (`Deletion · lower AUC is better`)
  - **Insertion Curve** (`Insertion · higher AUC is better`)
  - **Metrics Table:**
    - `Deletion AUC ↓`
    - `Insertion AUC ↑`
    - `Stability ρ ↑` (Spearman rank correlation across brightness/noise trials + valid trial count)
    - `Time (s) ↓`
  - **ROAR & KAR Curves & Table** (when available):
    - `ROAR (dataset retrain) · lower AUC is better`
    - `KAR (dataset retrain) · higher AUC is better`

---

### 2D. Uncertainty Tab (Analysis Inspector)
- **AI Certainty**
  - Certainty level (`High certainty` / `Moderate certainty` / `Low certainty` from `top_two_margin`)
  - Conformal prediction set size (`N possible condition(s)`)
- **Safety Guardrail**
  - High-risk melanoma/carcinoma check (`Passed · Standard` / `Alert · High-risk lesion flagged` / `Unable to Assess`)
- **Image Quality**
  - Focus, lighting, and clarity check (`Passed (%)` / `Warning (%)` / `Rejected · Blurry photo`)
- **Skin Photo Check**
  - Out-of-distribution (OOD) verification (`Passed · Valid skin photo` / `Warning · Unusual photo` / `Rejected · Not a skin photo`)
- **Deep Link**
  - `View detailed prediction sets` → `/analysis?module=conformal`

---

### 2E. Lesion Segmentation Panel
- **Header Actions**
  - `Generate mask` / `Show segmentation` / `Hide segmentation`
  - `Download mask` (binary PNG export)
  - Expand / Collapse toggle
- **Toolbar (Single-Line)**
  - Editing mode: `View`, `Add to mask`, `Erase`
  - Display mode: `Overlay`, `Black & white mask`
  - History: `Undo`, `Reset model mask`
- **Sliders & Canvas**
  - `Brush size` (`2 – 100 px`)
  - `Mask opacity` (`0 – 100 %`)
  - Interactive mask editor canvas
- **Report Action**
  - `Make Report` button → `/reports/new`

---

## 3. Advanced Analysis Page (`/analysis`)
- **Tab 1: Crop sensitivity (`?module=crop`)**
  - Full-image prediction vs. selected-region crop prediction comparison
  - Score shift / sensitivity delta
- **Tab 2: Prediction stability (`?module=stability`)**
  - Mode selector (`fast` / `ensemble`)
  - Run stability stress-test under image perturbations
  - Class consistency & score variance metrics
- **Tab 3: Prediction sets (`?module=conformal`)**
  - Conformal prediction sets across coverage levels
  - Included candidate conditions & set-size uncertainty breakdown

---

## 4. Model Evidence Page (`/evidence`)
- **Tab 1: Calibration (`?tab=calibration`)**
  - Temperature-scaling calibration evidence
  - Uncalibrated vs. cross-fitted calibrated ECE / reliability comparison
- **Tab 2: Validation (`?tab=validation`)**
  - Per-class benchmark sensitivity table across all **11 classes**:
    - Class code & name
    - Sensitivity (%)
    - Sample count (`n`)
    - Risk tier (`Critical`, `Pre-malignant`, `Benign`)
- **Tab 3: Subgroup & external (`?tab=subgroups`)**
  - **Location Reliability Matrix:**
    - `Body Location`
    - `AI Status` (`High Reliability` / `Caution: Limited Data`)
    - `Reason` (tested patient case count `n`)
  - CSV export button

---

## 5. Reports Pages (`/reports`, `/reports/new`, `/reports/edit/:reportId`)
- **Saved Reports (`/reports`)**
  - Search bar (Patient Name, Patient ID, Analysis ID, Diagnosis)
  - Report cards list (`View / Print`, `Edit`, `Download PDF`, `Delete`)
- **Make / Edit Report (`/reports/new`, `/reports/edit/:reportId`)**
  - Clinic information (`clinicName`, `clinicAddress`, `clinicContact`)
  - Patient & clinical history (`duration`, `reportedChanges`, `symptoms`, `relevantHistory`)
  - `ABCDE` dermoscopic flags
  - Key findings, observations, measurements
  - Suspected diagnosis & differential diagnoses
  - Triage (`Routine` / `Priority` / `Urgent`), Next action, Follow-up plan, Safety-net advice
  - Clinician concordance (`agree` / `disagree` / `unsure`), Review status (`Pending` / `Signed`)
  - Embedded visuals: **Lesion Image**, **Actual AttnLRP XAI Overlay**, **Lesion Segmentation Overlay**

---

## 6. DermaAssist Floating Chatbot (All Workspace Pages)
- **Header Controls**
  - `DermaAssist` title
  - Copy chat summary, Clear chat, Expand/Compact, Close
- **Case Context Bar**
  - Active `analysis_id`, leading class, `XAI ✓`, `Eval ✓`, `Mask ✓` badges
- **Chat Features**
  - Ask questions grounded in current case + medical knowledge base
  - Linked source citations
  - Text selection `Quote` popup
  - Thumbs-up / Thumbs-down message feedback
  - Persisted chat history per analysis

---

## 7. Settings, Profile & Help (`/settings`, `/profile`, `/help`)
- **Settings (`/settings`)**
  - `My Profile` link → `/profile`
  - `Security & Privacy`: `Change Password` form
  - `Report Preferences`: `Include XAI Attribution` toggle, `Include Lesion Segmentation` toggle
- **Profile (`/profile`)**
  - Clinician name, designation, and account info
- **Help (`/help`)**
  - Workflow guide, clinical limitations, and system documentation
