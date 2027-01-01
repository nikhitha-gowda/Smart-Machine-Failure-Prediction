"""Machine failure prediction pipeline.

This script implements a clean, reusable ML workflow for predicting machine failure
using the AI4I 2020 predictive maintenance dataset.

The project is organized into small, focused functions instead of a loose notebook-like
sequence of cells.
"""

from __future__ import annotations

import argparse
import logging
from pathlib import Path
from typing import Dict, Tuple

import joblib
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import seaborn as sns
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    auc,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import GridSearchCV, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

LOGGER = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
LEAKAGE_AND_ID_COLS = ["UDI", "Product ID", "TWF", "HDF", "PWF", "OSF", "RNF"]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train and evaluate a machine failure prediction model.")
    parser.add_argument(
        "--data-path",
        type=Path,
        default=PROJECT_ROOT / "dataset" / "ai4i_predictive_maintenance.csv",
        help="Path to the AI4I predictive maintenance CSV file.",
    )
    parser.add_argument(
        "--model-path",
        type=Path,
        default=Path(__file__).resolve().parent / "artifacts" / "predictive_maintenance_model.joblib",
        help="Where to save the trained model.",
    )
    parser.add_argument(
        "--skip-eda",
        action="store_true",
        help="Skip exploratory data analysis plots.",
    )
    parser.add_argument(
        "--log-level",
        default="INFO",
        choices=["DEBUG", "INFO", "WARNING", "ERROR"],
        help="Set the logging level.",
    )
    return parser.parse_args()


def configure_logging(log_level: str) -> None:
    logging.basicConfig(level=getattr(logging, log_level.upper()), format="%(levelname)s: %(message)s")


def load_dataset(csv_path: Path) -> pd.DataFrame:
    if not csv_path.exists():
        raise FileNotFoundError(f"Data file not found: {csv_path}")

    df = pd.read_csv(csv_path)
    LOGGER.info("Loaded dataset with %s rows and %s columns.", df.shape[0], df.shape[1])
    return df


def print_data_summary(df: pd.DataFrame) -> None:
    LOGGER.info("Dataset summary:\n%s", df.describe(include="all").to_string())
    LOGGER.info("Numerical columns: %s", df.select_dtypes(include=["int64", "float64"]).columns.tolist())
    LOGGER.info("Categorical columns: %s", df.select_dtypes(include=["object"]).columns.tolist())

    failure_counts = df["Machine failure"].value_counts()
    failure_percentages = df["Machine failure"].value_counts(normalize=True) * 100
    LOGGER.info("Target class distribution:")
    for value in [0, 1]:
        count = failure_counts.get(value, 0)
        percentage = failure_percentages.get(value, 0.0)
        LOGGER.info("  Class %s: %s (%0.2f%%)", value, count, percentage)

    LOGGER.info("Missing values per column:\n%s", df.isnull().sum().to_string())
    LOGGER.info("Duplicate rows found: %s", df.duplicated().sum())


def plot_eda(df: pd.DataFrame) -> None:
    sns.set_theme(style="whitegrid")
    plt.rcParams["figure.figsize"] = (12, 8)

    plt.figure(figsize=(6, 4))
    sns.countplot(data=df, x="Machine failure", palette="Set2")
    plt.title("Distribution of Machine Failure (Target)")
    plt.xlabel("Machine Failure (0 = No, 1 = Yes)")
    plt.ylabel("Count")
    plt.show()

    features_to_plot = [
        "Air temperature [K]",
        "Process temperature [K]",
        "Rotational speed [rpm]",
        "Torque [Nm]",
        "Tool wear [min]",
    ]

    fig, axes = plt.subplots(3, 2, figsize=(14, 15))
    axes = axes.flatten()
    for i, column in enumerate(features_to_plot):
        sns.histplot(
            data=df,
            x=column,
            hue="Machine failure",
            kde=True,
            ax=axes[i],
            bins=30,
            palette="Set1",
            multiple="stack",
        )
        axes[i].set_title(f"Distribution of {column}")

    axes[5].set_visible(False)
    plt.tight_layout()
    plt.show()

    numeric_df = df.select_dtypes(include=["int64", "float64"])
    plt.figure(figsize=(12, 10))
    sns.heatmap(numeric_df.corr(), annot=True, cmap="coolwarm", fmt=".2f", linewidths=0.5)
    plt.title("Correlation Heatmap")
    plt.show()


def engineer_features(df: pd.DataFrame) -> pd.DataFrame:
    engineered_df = df.copy()
    engineered_df["Temperature Difference [K]"] = (
        engineered_df["Process temperature [K]"] - engineered_df["Air temperature [K]"]
    )
    engineered_df["Mechanical Power [W]"] = engineered_df["Torque [Nm]"] * (
        2 * np.pi * engineered_df["Rotational speed [rpm]"] / 60.0
    )
    engineered_df["Torque Wear Interaction"] = (
        engineered_df["Torque [Nm]"] * engineered_df["Tool wear [min]"]
    )

    features_df = engineered_df.drop(columns=LEAKAGE_AND_ID_COLS, errors="ignore")
    features_df = pd.get_dummies(features_df, columns=["Type"], drop_first=True)
    return features_df


def prepare_training_data(features_df: pd.DataFrame) -> Tuple[pd.DataFrame, pd.Series, pd.DataFrame, pd.Series, pd.DataFrame, pd.Series]:
    X = features_df.drop(columns=["Machine failure"])
    y = features_df["Machine failure"]

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=0.2,
        random_state=42,
        stratify=y,
    )

    LOGGER.info("Training set shape: %s", X_train.shape)
    LOGGER.info("Testing set shape: %s", X_test.shape)
    return X, y, X_train, X_test, y_train, y_test


def build_models() -> Dict[str, Pipeline]:
    return {
        "Logistic Regression": Pipeline(
            [
                ("scaler", StandardScaler()),
                (
                    "clf",
                    LogisticRegression(class_weight="balanced", random_state=42, max_iter=1000),
                ),
            ]
        ),
        "Decision Tree": Pipeline(
            [("clf", DecisionTreeClassifier(class_weight="balanced", random_state=42))]
        ),
        "Random Forest": Pipeline(
            [("clf", RandomForestClassifier(class_weight="balanced", random_state=42))]
        ),
        "Gradient Boosting": Pipeline(
            [("clf", GradientBoostingClassifier(random_state=42))]
        ),
    }


def evaluate_model(model: Pipeline, X_test: pd.DataFrame, y_test: pd.Series) -> Dict[str, float]:
    y_pred = model.predict(X_test)
    y_prob = model.predict_proba(X_test)[:, 1] if hasattr(model, "predict_proba") else y_pred

    precision_vals, recall_vals, _ = precision_recall_curve(y_test, y_prob)
    pr_auc = auc(recall_vals, precision_vals)

    return {
        "Accuracy": accuracy_score(y_test, y_pred),
        "Precision": precision_score(y_test, y_pred),
        "Recall": recall_score(y_test, y_pred),
        "F1-Score": f1_score(y_test, y_pred),
        "ROC-AUC": roc_auc_score(y_test, y_prob),
        "PR-AUC": pr_auc,
    }


def train_and_evaluate_models(X_train: pd.DataFrame, X_test: pd.DataFrame, y_train: pd.Series, y_test: pd.Series) -> Tuple[Dict[str, Pipeline], pd.DataFrame]:
    models = build_models()
    results: Dict[str, Dict[str, float]] = {}

    for name, model in models.items():
        model.fit(X_train, y_train)
        LOGGER.info("Model trained: %s", name)
        results[name] = evaluate_model(model, X_test, y_test)

    results_df = pd.DataFrame(results).T
    LOGGER.info("Model evaluation results:\n%s", results_df.to_string())
    return models, results_df


def tune_gradient_boosting(X_train: pd.DataFrame, y_train: pd.Series) -> Pipeline:
    gb_pipeline = Pipeline([("clf", GradientBoostingClassifier(random_state=42))])
    param_grid = {
        "clf__n_estimators": [50, 100],
        "clf__learning_rate": [0.05, 0.1],
        "clf__max_depth": [3, 5],
    }

    grid_search = GridSearchCV(gb_pipeline, param_grid, cv=3, scoring="f1", n_jobs=-1)
    grid_search.fit(X_train, y_train)

    best_model = grid_search.best_estimator_
    LOGGER.info("Best hyperparameters: %s", grid_search.best_params_)
    return best_model


def plot_feature_importance(model: Pipeline, feature_names: pd.Index) -> None:
    importances = model.named_steps["clf"].feature_importances_
    feat_imp_df = pd.DataFrame({"Feature": feature_names, "Importance": importances}).sort_values(
        by="Importance", ascending=False
    )

    plt.figure(figsize=(10, 6))
    sns.barplot(data=feat_imp_df, x="Importance", y="Feature", palette="viridis")
    plt.title("Feature Importance of Best Tuned Gradient Boosting Model")
    plt.show()


def save_model(model: Pipeline, model_path: Path) -> None:
    model_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, model_path)
    LOGGER.info("Model saved successfully at: %s", model_path)


def predict_failure(
    model: Pipeline,
    feature_columns: pd.Index,
    machine_type: str,
    air_temp: float,
    process_temp: float,
    rotational_speed: float,
    torque: float,
    tool_wear: float,
) -> Dict[str, float | str]:
    machine_type = str(machine_type).upper()
    if machine_type not in {"L", "M", "H"}:
        raise ValueError("machine_type must be one of: 'L', 'M', or 'H'.")

    temp_diff = process_temp - air_temp
    mech_power = torque * (2 * np.pi * rotational_speed / 60.0)
    torque_wear = torque * tool_wear

    input_data = pd.DataFrame(
        {
            "Air temperature [K]": [air_temp],
            "Process temperature [K]": [process_temp],
            "Rotational speed [rpm]": [rotational_speed],
            "Torque [Nm]": [torque],
            "Tool wear [min]": [tool_wear],
            "Temperature Difference [K]": [temp_diff],
            "Mechanical Power [W]": [mech_power],
            "Torque Wear Interaction": [torque_wear],
            "Type_L": [1 if machine_type == "L" else 0],
            "Type_M": [1 if machine_type == "M" else 0],
        }
    )

    input_data = input_data.reindex(columns=feature_columns, fill_value=0)
    probability = float(model.predict_proba(input_data)[0, 1])

    if probability < 0.15:
        risk = "Low Risk"
    elif probability < 0.50:
        risk = "Medium Risk"
    else:
        risk = "High Risk"

    recommendation = "Proceed with normal operation" if risk != "High Risk" else "Schedule immediate maintenance!"

    return {
        "failure_probability": probability,
        "risk_category": risk,
        "recommendation": recommendation,
    }


def main() -> None:
    args = parse_args()
    configure_logging(args.log_level)

    df = load_dataset(args.data_path)
    print_data_summary(df)

    if not args.skip_eda:
        plot_eda(df)

    features_df = engineer_features(df)
    _, _, X_train, X_test, y_train, y_test = prepare_training_data(features_df)

    _, results_df = train_and_evaluate_models(X_train, X_test, y_train, y_test)

    best_model = tune_gradient_boosting(X_train, y_train)
    plot_feature_importance(best_model, X_train.columns)
    save_model(best_model, args.model_path)

    example = predict_failure(
        model=best_model,
        feature_columns=X_train.columns,
        machine_type="L",
        air_temp=300.0,
        process_temp=310.0,
        rotational_speed=1400,
        torque=55.0,
        tool_wear=200,
    )
    LOGGER.info("Example prediction: %s", example)
    LOGGER.info("Results summary:\n%s", results_df.to_string())


if __name__ == "__main__":
    main()
