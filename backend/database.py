"""Small PostgreSQL connectivity helper for the development API."""
from __future__ import annotations

import logging
import os
from pathlib import Path

try:
    import psycopg
    from psycopg.rows import dict_row
    from psycopg.types.json import Jsonb
except ImportError:
    psycopg = None
    dict_row = None
    Jsonb = None
from dotenv import load_dotenv

logger = logging.getLogger(__name__)

# Load local secrets for direct PowerShell runs; Docker can also provide env vars.
load_dotenv(Path(__file__).with_name(".env"), override=False)


class DatabaseUnavailable(RuntimeError):
    pass


class AnalysisMismatch(ValueError):
    pass


def save_analysis_snapshot(result: dict) -> None:
    """Store only server-produced inference results; never overwrite an ID."""
    try:
        with psycopg.connect(_database_url(), connect_timeout=8) as connection:
            connection.execute(
                "INSERT INTO public.analyses (id, model_version, input_hash, response_snapshot) VALUES (%s, %s, %s, %s)",
                (result['analysis_id'], result['model_version'], result['input_hash'], Jsonb(result)),
            )
    except DatabaseUnavailable:
        raise
    except Exception as exc:
        logger.warning('Analysis storage failed (%s)', type(exc).__name__)
        raise DatabaseUnavailable('Analysis storage is unavailable') from exc


def save_explanation_snapshot(analysis_id: str, explanation_id: str, result: dict) -> None:
    """Attach explanation provenance only when its model and input match."""
    evidence = {key: value for key, value in result.items() if key != 'image_map'}
    try:
        with psycopg.connect(_database_url(), connect_timeout=8) as connection:
            row = connection.execute(
                "INSERT INTO public.analysis_explanations (id, analysis_id, model_version, input_hash, evidence) "
                "SELECT %s, id, model_version, input_hash, %s FROM public.analyses "
                "WHERE id = %s AND model_version = %s AND input_hash = %s RETURNING id",
                (explanation_id, Jsonb(evidence), analysis_id, result['model_version'], result['input_hash']),
            ).fetchone()
            if row is None:
                raise AnalysisMismatch('Explanation does not match a saved analysis')
    except (DatabaseUnavailable, AnalysisMismatch):
        raise
    except Exception as exc:
        logger.warning('Explanation storage failed (%s)', type(exc).__name__)
        raise DatabaseUnavailable('Explanation storage is unavailable') from exc


def _database_url() -> str:
    if psycopg is None:
        raise DatabaseUnavailable("Database driver (psycopg) is not installed")
    value = os.getenv("DATABASE_URL")
    if not value:
        raise DatabaseUnavailable("Database is not configured")
    return value


def check_database_connection() -> dict[str, str]:
    """Run a read-only connectivity check without exposing connection details."""
    try:
        database_url = _database_url()
    except DatabaseUnavailable:
        return {"status": "not_configured"}

    try:
        with psycopg.connect(database_url, connect_timeout=5) as connection:
            database_name = connection.execute("SELECT current_database()").fetchone()[0]
        return {"status": "connected", "database": database_name}
    except Exception as exc:
        # Never log the exception message: drivers may include connection details.
        logger.warning("Database connectivity check failed (%s)", type(exc).__name__)
        return {"status": "unavailable"}


def create_doctor_assessment(payload: dict) -> dict:
    query = """
        INSERT INTO public.doctor_assessments (
            patient_id, patient_name, analysis_id, model_version, leading_class, model_scores, patient_metadata,
            image_snapshot, uncertainty, ensemble, input_policy, tta, limitations,
            decision, confidence, suspected_diagnosis, differential_diagnoses,
            clinical_note, next_action
        ) VALUES (
            %(patient_id)s, %(patient_name)s, %(analysis_id)s, %(model_version)s, %(leading_class)s, %(model_scores)s,
            %(patient_metadata)s, %(image_snapshot)s, %(uncertainty)s, %(ensemble)s,
            %(input_policy)s, %(tta)s, %(limitations)s, %(decision)s, %(confidence)s, %(suspected_diagnosis)s,
            %(differential_diagnoses)s, %(clinical_note)s, %(next_action)s
        )
        RETURNING id, patient_id, patient_name, analysis_id, model_version, leading_class, model_scores,
                  patient_metadata, image_snapshot, uncertainty, ensemble, input_policy, tta,
                  limitations, decision, confidence,
                  suspected_diagnosis, differential_diagnoses, clinical_note,
                  next_action, reviewer_user_id, reviewer_name, created_at
    """
    uncertainty_data = dict(payload["uncertainty"])
    if payload.get("assessment_status"):
        uncertainty_data["assessment_status"] = payload["assessment_status"]
    if payload.get("doctor_override") is not None:
        uncertainty_data["doctor_override"] = bool(payload["doctor_override"])
    if payload.get("rejection_reasons"):
        uncertainty_data["rejection_reasons"] = list(payload["rejection_reasons"])

    parameters = {
        **payload,
        "model_scores": Jsonb(payload["model_scores"]),
        "patient_metadata": Jsonb(payload["patient_metadata"]),
        "uncertainty": Jsonb(uncertainty_data),
        "ensemble": Jsonb(payload["ensemble"]),
    }
    cleanup_query = """
        DELETE FROM public.doctor_assessments
        WHERE id NOT IN (
            SELECT id FROM public.doctor_assessments
            ORDER BY created_at DESC
            LIMIT 5
        )
    """
    try:
        with psycopg.connect(_database_url(), connect_timeout=8, row_factory=dict_row) as connection:
            row = dict(connection.execute(query, parameters).fetchone())
            connection.execute(cleanup_query)
            return row
    except DatabaseUnavailable:
        raise
    except Exception as exc:
        logger.exception("Could not create doctor assessment (%s)", type(exc).__name__)
        raise DatabaseUnavailable("Assessment storage is unavailable") from exc


def list_doctor_assessments(limit: int = 5) -> list[dict]:
    effective_limit = min(max(limit, 1), 5)
    query = """
        SELECT id, patient_id, patient_name, analysis_id, model_version, leading_class, model_scores,
               patient_metadata, image_snapshot, uncertainty, ensemble, input_policy, tta,
               limitations, decision, confidence,
               suspected_diagnosis, differential_diagnoses, clinical_note,
               next_action, reviewer_user_id, reviewer_name, created_at
        FROM public.doctor_assessments
        ORDER BY created_at DESC
        LIMIT %s
    """
    try:
        with psycopg.connect(_database_url(), connect_timeout=8, row_factory=dict_row) as connection:
            return [dict(row) for row in connection.execute(query, (effective_limit,)).fetchall()]
    except DatabaseUnavailable:
        raise
    except Exception as exc:
        logger.exception("Could not list doctor assessments (%s)", type(exc).__name__)
        raise DatabaseUnavailable("Assessment storage is unavailable") from exc


def update_doctor_assessment(assessment_id: str, payload: dict) -> dict | None:
    query = """
        UPDATE public.doctor_assessments
        SET decision = %(decision)s,
            confidence = %(confidence)s,
            suspected_diagnosis = %(suspected_diagnosis)s,
            differential_diagnoses = %(differential_diagnoses)s,
            clinical_note = %(clinical_note)s,
            next_action = %(next_action)s
        WHERE id = %(id)s
        RETURNING id, patient_id, patient_name, analysis_id, model_version, leading_class, model_scores,
                  patient_metadata, image_snapshot, uncertainty, ensemble, input_policy, tta,
                  limitations, decision, confidence,
                  suspected_diagnosis, differential_diagnoses, clinical_note,
                  next_action, reviewer_user_id, reviewer_name, created_at
    """
    parameters = {**payload, "id": assessment_id}
    try:
        with psycopg.connect(_database_url(), connect_timeout=8, row_factory=dict_row) as connection:
            row = connection.execute(query, parameters).fetchone()
            return dict(row) if row else None
    except DatabaseUnavailable:
        raise
    except Exception as exc:
        logger.exception("Could not update doctor assessment (%s)", type(exc).__name__)
        raise DatabaseUnavailable("Assessment storage is unavailable") from exc


def delete_doctor_assessment(assessment_id: str) -> bool:
    query = "DELETE FROM public.doctor_assessments WHERE id = %s RETURNING id"
    try:
        with psycopg.connect(_database_url(), connect_timeout=8) as connection:
            row = connection.execute(query, (assessment_id,)).fetchone()
            return row is not None
    except DatabaseUnavailable:
        raise
    except Exception as exc:
        logger.exception("Could not delete doctor assessment (%s)", type(exc).__name__)
        raise DatabaseUnavailable("Assessment storage is unavailable") from exc


def create_prescription(payload: dict) -> dict:
    query = """
        INSERT INTO public.prescriptions (
            assessment_id, patient_id, patient_name, analysis_id, model_version, leading_class,
            patient_metadata, symptoms, allergy_status, allergy_details, medications, follow_up
        ) VALUES (
            %(assessment_id)s, %(patient_id)s, %(patient_name)s, %(analysis_id)s, %(model_version)s,
            %(leading_class)s, %(patient_metadata)s, %(symptoms)s, %(allergy_status)s,
            %(allergy_details)s, %(medications)s, %(follow_up)s
        )
        RETURNING id, assessment_id, patient_id, patient_name, analysis_id, model_version,
                  leading_class, patient_metadata, symptoms, allergy_status,
                  allergy_details, medications, follow_up, prescriber_user_id,
                  prescriber_name, created_at
    """
    parameters = {
        **payload,
        "patient_metadata": Jsonb(payload["patient_metadata"]),
        "medications": Jsonb(payload["medications"]),
    }
    try:
        with psycopg.connect(_database_url(), connect_timeout=8, row_factory=dict_row) as connection:
            return dict(connection.execute(query, parameters).fetchone())
    except DatabaseUnavailable:
        raise
    except psycopg.errors.UniqueViolation as exc:
        raise ValueError("A prescription already exists for this analysis") from exc
    except Exception as exc:
        logger.exception("Could not create prescription (%s)", type(exc).__name__)
        raise DatabaseUnavailable("Prescription storage is unavailable") from exc


def list_prescriptions(limit: int = 100) -> list[dict]:
    query = """
        SELECT id, assessment_id, patient_id, patient_name, analysis_id, model_version,
               leading_class, patient_metadata, symptoms, allergy_status,
               allergy_details, medications, follow_up, prescriber_user_id,
               prescriber_name, created_at
        FROM public.prescriptions
        ORDER BY created_at DESC
        LIMIT %s
    """
    try:
        with psycopg.connect(_database_url(), connect_timeout=8, row_factory=dict_row) as connection:
            return [dict(row) for row in connection.execute(query, (limit,)).fetchall()]
    except DatabaseUnavailable:
        raise
    except Exception as exc:
        logger.exception("Could not list prescriptions (%s)", type(exc).__name__)
        raise DatabaseUnavailable("Prescription storage is unavailable") from exc
