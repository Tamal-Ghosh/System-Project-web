# DermaScope — ER Diagram & Class Diagram

> Edit the Mermaid code blocks below directly in VS Code, GitHub, or [mermaid.live](https://mermaid.live) to customize and export as PNG/SVG.

---

## 1. Entity-Relationship (ER) Diagram

Covers the PostgreSQL schemas (`auth`, `public`, and `assistant`) defined in `backend/migrations/001`–`011`.

```mermaid
erDiagram
    AUTH_USERS {
        uuid id PK
    }

    ANALYSES {
        uuid id PK
        uuid owner_user_id FK
        text model_version
        text input_hash
        jsonb response_snapshot
        timestamptz created_at
    }

    ANALYSIS_EXPLANATIONS {
        uuid id PK
        uuid analysis_id FK
        text model_version
        text input_hash
        jsonb evidence
        timestamptz created_at
    }

    DOCTOR_ASSESSMENTS {
        uuid id PK
        uuid analysis_id
        text patient_id
        text patient_name
        text model_version
        text leading_class
        jsonb model_scores
        jsonb patient_metadata
        text image_snapshot
        jsonb uncertainty
        jsonb ensemble
        text input_policy
        boolean tta
        text_array limitations
        text decision
        smallint confidence
        text suspected_diagnosis
        text_array differential_diagnoses
        text clinical_note
        text next_action
        uuid reviewer_user_id FK
        text reviewer_name
        timestamptz created_at
    }

    PRESCRIPTIONS {
        uuid id PK
        uuid assessment_id FK
        uuid analysis_id UK
        text patient_id
        text patient_name
        text model_version
        text leading_class
        jsonb patient_metadata
        text_array symptoms
        text allergy_status
        text allergy_details
        jsonb medications
        text follow_up
        uuid prescriber_user_id FK
        text prescriber_name
        timestamptz created_at
    }

    ASSISTANT_CASE_SESSIONS {
        text analysis_id PK
        text token_hash
        double expires
        jsonb context
        timestamptz created_at
    }

    ASSISTANT_MESSAGES {
        uuid id PK
        text analysis_id
        text question
        jsonb response
        bigint sequence UK
        timestamptz created_at
    }

    ASSISTANT_FEEDBACK {
        uuid id PK
        uuid message_id FK
        text rating
        timestamptz created_at
    }

    ASSISTANT_KNOWLEDGE_DOCUMENTS {
        text id PK
        text title
        text version
        text source_url
        text license
        text document_type
        text checksum
        text status
        text reviewer
        text embedding_model
        integer dimensions
    }

    ASSISTANT_KNOWLEDGE_CHUNKS {
        text id PK
        text document_id FK
        integer ordinal
        jsonb payload
        vector_768 embedding
    }

    ASSISTANT_CLASS_OVERVIEWS {
        text class_label PK
        text language PK
        text version
        text answer
        jsonb source_ids
        jsonb source_checksums
    }

    AUTH_USERS ||--o{ ANALYSES : "owns (owner_user_id)"
    AUTH_USERS ||--o{ DOCTOR_ASSESSMENTS : "reviews (reviewer_user_id)"
    AUTH_USERS ||--o{ PRESCRIPTIONS : "prescribes (prescriber_user_id)"
    ANALYSES ||--o{ ANALYSIS_EXPLANATIONS : "has explanations"
    DOCTOR_ASSESSMENTS |o--o| PRESCRIPTIONS : "optional link (assessment_id)"
    ASSISTANT_MESSAGES ||--o{ ASSISTANT_FEEDBACK : "receives rating"
    ASSISTANT_KNOWLEDGE_DOCUMENTS ||--o{ ASSISTANT_KNOWLEDGE_CHUNKS : "splits into chunks"
```

---

## 2. Class Diagram (Backend Inference, Segmentation & Assistant Architecture)

Covers the active Python services, storage adapters, and API request models in `backend/`.

```mermaid
classDiagram
    class E55Service {
        +Predictor predictor
        +string version
        +bool requires_clinical
        +TemperatureCalibration calibration
        +__init__(root)
        +predict(image, age, sex, site, clinical) dict
    }

    class SegFormerB2Service {
        +string method
        +bool requires_prompt
        +Path folder
        +status() dict
        +predict(image, input_hash, image_type, site) dict
    }

    class NnUNetService {
        +Path folder
        +status() dict
        +predict(image, input_hash, image_type, site) dict
    }

    class PostgresCaseSessions {
        +string url
        +int ttl
        +int capacity
        +register(snapshot) string
        +get(analysis_id, token) dict
        +attach_explanation(analysis_id, token, result) void
        +attach_fields(analysis_id, token, updates) void
    }

    class ChatHistory {
        +add(analysis_id, question, response) string
        +list(analysis_id) list
        +rate(analysis_id, message_id, rating) void
    }

    class PostgresChatHistory {
        +string url
        +add(analysis_id, question, response) string
        +list(analysis_id) list
        +rate(analysis_id, message_id, rating) void
    }

    class PostgresClassOverviews {
        +string url
        +get(class_label, language) dict
    }

    class PostgresKnowledgeStore {
        +string url
        +search(query_embedding, top_k) list
    }

    class HybridRetriever {
        +KnowledgeStore store
        +retrieve(query, query_embedding, top_k) list
    }

    class GeminiCaseGenerator {
        +generate(question, case_context, evidence, history) dict
    }

    class GeminiEmbeddings {
        +embed(text) list~float~
    }

    class DoctorAssessmentRequest {
        +string patient_id
        +string patient_name
        +UUID analysis_id
        +string model_version
        +string leading_class
        +list~ScoreSnapshot~ model_scores
        +PatientMetadataSnapshot patient_metadata
        +string decision
        +int confidence
        +string next_action
    }

    class PrescriptionRequest {
        +UUID assessment_id
        +string patient_id
        +UUID analysis_id
        +list~string~ symptoms
        +string allergy_status
        +list~MedicationItem~ medications
    }

    class MedicationItem {
        +string name
        +string dose
        +string frequency
        +string duration
        +string instructions
    }

    ChatHistory <|-- PostgresChatHistory : extends
    HybridRetriever --> PostgresKnowledgeStore : queries
    GeminiCaseGenerator ..> HybridRetriever : uses evidence
    GeminiCaseGenerator ..> PostgresCaseSessions : reads context
    PrescriptionRequest *-- MedicationItem : contains 1..10
    PrescriptionRequest --> DoctorAssessmentRequest : optionally links
```
