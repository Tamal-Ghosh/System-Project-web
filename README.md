# DermaScope — Clinical Skin-Lesion Analysis Workspace

DermaScope is a clinical decision-support and research interface built around the **E55 Multi-Scale DermFM** transformer ensemble, paired with **AttnLRP** visual explainability, **SegFormer MiT-B2** lesion segmentation, uncertainty quantification, structured clinical PDF reporting, and **DermaAssist** (a case-grounded RAG assistant).

> **Research Notice:** Model scores, attribution maps, and segmentation masks are decision-support outputs, not standalone clinical diagnoses.

---

## Key Features

- **11-Class Classification (E55 DermFM):**
  - 5-fold ensemble inference (`MEL`, `BCC`, `SCCKA`, `NV`, `BKL`, `AKIEC`, `DF`, `VASC`, `INF`, `BEN_OTH`, `MAL_OTH`) with optional TTA.
  - Interactive ROI crop (`Original photo`, `Selected crop`, `Model View (224 × 224)` with `Margin alert`), patient metadata (`Patient name`, `Patient ID`, `Age`, `Gender`, `Lesion location`), and request cancellation.
- **Explainable AI (XAI) & Numerical Faithfulness:**
  - On-demand **AttnLRP** heatmaps (`Overlay`, `Positive/Negative`, `Absolute magnitude`, `Original (224×224)`) with opacity control.
  - Exact grouped **Metadata Shapley Values** (`age`, `sex`, `site`).
  - Live **Numerical XAI Evaluation** (`Deletion AUC`, `Insertion AUC`, `Stability ρ`, and Fold-0 ROAR/KAR retraining curves).
- **Lesion Segmentation (`segformer_b2`):**
  - Pinned SMP **SegFormer MiT-B2** full-image mask generation with `View` / `Add to mask` / `Erase` brush tools, `Overlay` / `Black & white mask` display modes, `Undo` / `Reset`, opacity/brush sliders, and PNG export.
- **Uncertainty & Advanced Analysis (`/analysis`):**
  - **Uncertainty Tab:** AI Certainty (`top_two_margin` + conformal set size), Safety Guardrail, Image Quality score, and Skin Photo Check (OOD).
  - **Advanced Modules:** Crop Sensitivity, Prediction Stability stress-testing (`fast` / `ensemble`), and Conformal Prediction Sets.
- **Model Evidence (`/evidence`):**
  - Temperature-scaling Calibration evidence, 11-class Validation sensitivity benchmarks, and **Location Reliability Matrix** (`Body Location`, `AI Status`, `Reason`).
- **Clinical Reports (`/reports`, `/reports/new`):**
  - Preloaded & cached recent 10 reports with optimistic saving, search, edit, delete, and printable PDF export embedding the Lesion Image, AttnLRP XAI overlay, and Segmentation overlay.
- **DermaAssist Chatbot:**
  - Floating case-grounded RAG assistant backed by PostgreSQL (`assistant` schema + `pgvector`), hybrid retrieval, linked citations, message feedback, and persisted chat history.
- **Clinician Auth & Session Persistence:**
  - Firebase Authentication (`/login`, `/register`), instant cached session restore on refresh, and active analysis persistence across page navigation and browser refreshes (reset via **New analysis**).

---

## Local Development Run

### 1. Backend (`FastAPI` + `Uvicorn` on port `8000`)
Configure `backend/.env` (database URL, Gemini API key, `E55_BUNDLE_PATH`, `SEGMENTATION_PROVIDER=segformer_b2`, `SEGMENTATION_MODEL_DIR`, `ANALYSIS_PERSISTENCE_ENABLED=true`) and `backend/model.local.json`, then run:

```powershell
powershell -ExecutionPolicy Bypass -File .\run_inference.ps1
```
# DermaScope — Clinical Skin-Lesion Analysis Workspace

DermaScope is a clinical decision-support and research interface built around the **E55 Multi-Scale DermFM** transformer ensemble, paired with **AttnLRP** visual explainability, **SegFormer MiT-B2** lesion segmentation, uncertainty quantification, structured clinical PDF reporting, and **DermaAssist** (a case-grounded RAG assistant).

> **Research Notice:** Model scores, attribution maps, and segmentation masks are decision-support outputs, not standalone clinical diagnoses. They should not replace professional medical judgment.

---

## Key Features

- **11-Class Classification (E55 DermFM):**
  - 5-fold ensemble inference (`MEL`, `BCC`, `SCCKA`, `NV`, `BKL`, `AKIEC`, `DF`, `VASC`, `INF`, `BEN_OTH`, `MAL_OTH`) with optional TTA.
  - Interactive ROI crop (`Original photo`, `Selected crop`, `Model View (224 × 224)` with `Margin alert`), patient metadata (`Patient name`, `Patient ID`, `Age`, `Gender`, `Lesion location`), and request cancellation.

- **Explainable AI (XAI) & Numerical Faithfulness:**
  - On-demand **AttnLRP** heatmaps (`Overlay`, `Positive/Negative`, `Absolute magnitude`, `Original (224×224)`) with opacity control.
  - Exact grouped **Metadata Shapley Values** (`age`, `sex`, `site`).
  - Live **Numerical XAI Evaluation** (`Deletion AUC`, `Insertion AUC`, `Stability ρ`, and Fold-0 ROAR/KAR retraining curves).

- **Lesion Segmentation (`segformer_b2`):**
  - Pinned SMP **SegFormer MiT-B2** full-image mask generation with `View` / `Add to mask` / `Erase` brush tools, `Overlay` / `Black & white mask` display modes, `Undo` / `Reset`, opacity/brush sliders, and PNG export.

- **Uncertainty & Advanced Analysis (`/analysis`):**
  - **Uncertainty Tab:** AI Certainty (`top_two_margin` + conformal set size), Safety Guardrail, Image Quality score, and Skin Photo Check (OOD).
  - **Advanced Modules:** Crop Sensitivity, Prediction Stability stress-testing (`fast` / `ensemble`), and Conformal Prediction Sets.

- **Model Evidence (`/evidence`):**
  - Temperature-scaling Calibration evidence, 11-class Validation sensitivity benchmarks, and **Location Reliability Matrix** (`Body Location`, `AI Status`, `Reason`).

- **Clinical Reports (`/reports`, `/reports/new`):**
  - Preloaded & cached recent 10 reports with optimistic saving, search, edit, delete, and printable PDF export embedding the Lesion Image, AttnLRP XAI overlay, and Segmentation overlay.

- **DermaAssist Chatbot:**
  - Floating case-grounded RAG assistant backed by PostgreSQL (`assistant` schema + `pgvector`), hybrid retrieval, linked citations, message feedback, and persisted chat history.

- **Clinician Auth & Session Persistence:**
  - Firebase Authentication (`/login`, `/register`), instant cached session restore on refresh, and active analysis persistence across page navigation and browser refreshes (reset via **New analysis**).

---

## Prerequisites

Before running DermaScope, make sure you have:

- Python (compatible version)
- Node.js and npm
- PostgreSQL with `pgvector` extension
- Firebase project and credentials
- Gemini API key
- E55 model checkpoint and configuration
- SegFormer MiT-B2 model weights

---

## Local Development Run

### 1. Backend (`FastAPI` + `Uvicorn` on port `8000`)

Configure `backend/.env` (database URL, Gemini API key, `E55_BUNDLE_PATH`, `SEGMENTATION_PROVIDER=segformer_b2`, `SEGMENTATION_MODEL_DIR`, `ANALYSIS_PERSISTENCE_ENABLED=true`) and `backend/model.local.json`, then run:

```powershell
powershell -ExecutionPolicy Bypass -File .\run_inference.ps1
```

### 2. Frontend (`Vite` + `React` on port `5173`)

Configure `frontend/.env` (`VITE_FIREBASE_*` keys from `frontend/.env.example`), then run:

```powershell
Set-Location .\frontend

npm install

npm run dev -- --host 127.0.0.1 --port 5173
```

The Vite dev server proxies `/api` and `/health` to `http://127.0.0.1:8000` (with a 15-minute proxy timeout for CPU-heavy XAI/stability runs).

---

## Docker Workflow

See [docker/README.md](docker/README.md) and [compose.yaml](compose.yaml) for containerized execution (`RUN_DOCKER.cmd` / `docker compose up -d`).

---

## Documentation

- [docs/WEBSITE_FEATURES_GUIDE.md](docs/WEBSITE_FEATURES_GUIDE.md) — Page-by-page & tab-by-tab feature breakdown.
- [docs/diagrams/er_and_class_diagrams.md](docs/diagrams/er_and_class_diagrams.md) — PostgreSQL ER Diagram & Backend Class Diagram (Mermaid).
- [docs/xai.md](docs/xai.md) — XAI methods, request format, and evaluation details.
### 2. Frontend (`Vite` + `React` on port `5173`)
Configure `frontend/.env` (`VITE_FIREBASE_*` keys from `frontend/.env.example`), then run:

```powershell
Set-Location .\frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

The Vite dev server proxies `/api` and `/health` to `http://127.0.0.1:8000` (with a 15-minute proxy timeout for CPU-heavy XAI/stability runs).

---

## Docker Workflow

See [docker/README.md](docker/README.md) and [compose.yaml](compose.yaml) for containerized execution (`RUN_DOCKER.cmd` / `docker compose up -d`).

---

## Documentation

- [docs/WEBSITE_FEATURES_GUIDE.md](docs/WEBSITE_FEATURES_GUIDE.md) — Page-by-page & tab-by-tab feature breakdown.
- [docs/diagrams/er_and_class_diagrams.md](docs/diagrams/er_and_class_diagrams.md) — PostgreSQL ER Diagram & Backend Class Diagram (Mermaid).
- [docs/xai.md](docs/xai.md) — XAI methods, request format, and evaluation details.
