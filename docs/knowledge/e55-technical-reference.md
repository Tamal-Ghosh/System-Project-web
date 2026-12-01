# E55 Multiscale-Regions Technical Reference

Model version: `e55-multiscale-c769f025f83f3f0f` (`E55_multiscale_regions_Kaggle`, variant `multiscale_regions`). This is a project-authored technical reference for the deployed E55 system, not a clinical validation study or treatment guideline.

## Architecture and Five-Fold TTA Inference
The E55 deployment uses a visual transformer foundation (`DermFM`) combined with five trained fold low-rank adapters (LoRA), learned fine- and coarse-scale region pooling, within-image and cross-image region relations, prototypes, and metadata-conditioned class queries (age, sex, and lesion body site). The complete offline bundle (`full_model.pth`) stores the shared visual foundation and all five fold adapters/heads together.

In the web deployment, the user provides one dermoscopic lesion image along with optional age, sex, and body-site metadata. Because the model was trained on paired dermoscopic and clinical photographs, the single-image web deployment duplicates the dermoscopic image into both visual branches. For each of the five folds, the runtime averages the logits of three test-time augmentation (TTA) views (original image, horizontal flip, and vertical flip), applies softmax, and averages the five fold probability distributions.

## Class Outputs, Calibration, and Uncertainty
The classifier outputs 11 raw class scores (`MEL`, `NV`, `BCC`, `BKL`, `AKIEC`, `SCCKA`, `VASC`, `DF`, `INF`, `MAL_OTH`, `BEN_OTH`), the leading class, and separate threshold-mapped decision scores. Live temperature scaling is not applied in runtime inference, so class percentages represent uncalibrated model scores rather than calibrated clinical disease probabilities.

Five-fold out-of-fold paired-image validation (`dermfm-multiscale-oof-c769f025`, 5,240 samples) measured a top-label ECE of 0.0714 and a Brier score of 0.3194. This out-of-fold paired-image evaluation is not a single-image clinical validation of the deployed ensemble.

Uncertainty signals reported alongside the prediction include:
- **Normalized predictive entropy:** measures spread across all 11 class scores (lower means more concentrated probability mass).
- **Top-two margin:** the score difference between the leading class and the second-highest class.
- **Ensemble agreement:** the fraction of individual fold predictions matching the overall ensemble leading class.
- **Conformal prediction set (when evaluated):** a set of plausible classes at a target confidence level.

Image Quality Assessment (IQA: focus, exposure, glare, framing) and Out-of-Distribution (OOD) / rejection checks flag low-quality or out-of-domain inputs.

## Explainability (XAI), Faithfulness Evaluation, and Metadata Attribution
E55 supports pixel-level explainability via **AttnLRP** (Attention + Gradient LRP), **ViT-CX** (Feature-Mask Perturbation), and **Integrated Gradients** using either a `blur` or `zero` baseline. Each image explanation targets one selected class logit from one selected fold (`fold_logit`, without TTA) rather than the full five-fold TTA ensemble.

When XAI faithfulness and stability evaluation is run, it reports:
- **Deletion AUC:** how quickly model confidence drops as the most highlighted pixels are progressively removed (lower indicates sharper focus on decision-critical pixels).
- **Insertion AUC:** how quickly model confidence recovers as highlighted pixels are progressively restored onto a baseline (higher indicates stronger sufficiency of the highlighted region).
- **Stability Spearman:** rank correlation of attribution maps under small input perturbations (values closer to 1.0 indicate higher map consistency).

Grouped metadata Shapley attribution measures output sensitivity to age, sex, and body-site groups relative to specified baselines. It reflects model sensitivity rather than causal clinical proof.

## Lesion Segmentation
Lesion boundary segmentation is powered by **SegFormer-B2** (`segformer_b2`), which generates a lesion mask overlay or abstains (`no_target` or `ambiguous`) when a clear lesion target cannot be isolated.

## Grounding and Abstention Rules
The assistant must only report XAI maps, XAI evaluation metrics (Deletion AUC, Insertion AUC, Stability Spearman), conformal sets, or segmentation masks when those results are present in the current case session. If a module has not been run yet, the assistant must state that it is not available yet rather than inventing values or describing unseen image regions.
