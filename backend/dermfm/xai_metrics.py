"""Numerical XAI metrics, independent of plotting and display normalization.

Ranks use signed patch sums for additive maps and patch means for relative maps.
No metric here claims lesion localization or clinical correctness.
"""
import numpy as np
try:
    from scipy.stats import spearmanr
except ModuleNotFoundError:
    def _rankdata(x):
        x = np.asarray(x, dtype=np.float64).ravel()
        order = np.argsort(x, kind='mergesort')
        ranks = np.empty_like(order, dtype=np.float64)
        sorted_x = x[order]
        n = len(sorted_x)
        i = 0
        while i < n:
            j = i + 1
            while j < n and sorted_x[j] == sorted_x[i]:
                j += 1
            avg_rank = 0.5 * (i + j - 1) + 1.0
            ranks[order[i:j]] = avg_rank
            i = j
        return ranks

    class _SpearmanResult:
        def __init__(self, statistic):
            self.statistic = statistic
            self.pvalue = float('nan')
        def __iter__(self):
            return iter((self.statistic, self.pvalue))

    def spearmanr(a, b):
        ra = _rankdata(a)
        rb = _rankdata(b)
        da = ra - ra.mean()
        db = rb - rb.mean()
        denom = np.sqrt((da * da).sum() * (db * db).sum())
        rho = float((da * db).sum() / denom) if denom > 0 else float('nan')
        return _SpearmanResult(rho)


def patch_values(values, patch_size=16, additive=False):
    a = np.asarray(values, dtype=np.float64)
    if a.ndim != 2 or not np.isfinite(a).all():
        raise ValueError('A finite two-dimensional numerical attribution is required')
    h, w = a.shape
    if h % patch_size or w % patch_size:
        raise ValueError('Patch size must divide map dimensions')
    blocks = a.reshape(h // patch_size, patch_size, w // patch_size, patch_size)
    return blocks.sum((1, 3)) if additive else blocks.mean((1, 3))


def ranking(values):
    return np.argsort(-np.asarray(values).ravel(), kind='stable')


def similarity(first, second, top_fraction=.2):
    a, b = np.asarray(first).ravel(), np.asarray(second).ravel()
    if not len(a) or a.shape != b.shape or not np.isfinite(a).all() or not np.isfinite(b).all():
        raise ValueError('Finite, matched maps required')
    rho = float(spearmanr(a, b).statistic) if np.ptp(a) and np.ptp(b) else None
    k = max(1, int(np.ceil(len(a) * top_fraction)))
    left, right = set(ranking(a)[:k]), set(ranking(b)[:k])
    return dict(spearman=rho, top20_jaccard=len(left & right) / len(left | right))


def patch_mask(order, fraction, shape=(224, 224), patch_size=16):
    h, w = shape
    n = (h // patch_size) * (w // patch_size)
    order = np.asarray(order)
    if sorted(order.tolist()) != list(range(n)) or not 0 <= fraction <= 1:
        raise ValueError('A patch permutation and fraction in [0,1] are required')
    flat = np.zeros(n, np.float32)
    flat[order[:int(round(n * fraction))]] = 1
    return flat.reshape(h // patch_size, w // patch_size).repeat(patch_size, 0).repeat(patch_size, 1)


def curve_auc(fractions, scores):
    x, y = np.asarray(fractions, float), np.asarray(scores, float)
    if len(x) != len(y) or len(x) < 2 or not np.isfinite(y).all() or not np.all(np.diff(x) > 0):
        raise ValueError('Finite scores at increasing fractions required')
    return float(np.trapezoid(y, x))


def global_infidelity(attributions, removed_patch_masks, output_deltas):
    """Unnormalized global-attribution infidelity for baseline replacement masks.

    IG already multiplies by (x-baseline), so its perturbation multiplier is the
    binary removed-feature indicator, not another multiplication by pixel values.
    Metadata is held fixed. Units are squared target-logit units.
    """
    a = np.asarray(attributions, float).ravel()
    masks, deltas = np.asarray(removed_patch_masks, float), np.asarray(output_deltas, float)
    if deltas.ndim != 1 or not len(deltas) or masks.ndim != 2 or masks.shape != (len(deltas), len(a)):
        raise ValueError('Perturbation masks, attribution and deltas must align')
    predicted = masks @ a
    if not np.isfinite(predicted).all() or not np.isfinite(deltas).all():
        raise ValueError('Infidelity inputs must be finite')
    errors = (predicted - deltas) ** 2
    return dict(value=float(errors.mean()), samples=len(deltas),
                output_delta_mse=float(np.mean(deltas ** 2)),
                predicted_deltas=predicted.tolist(), observed_deltas=deltas.tolist(),
                squared_errors=errors.tolist(), units='squared_member_target_logit', normalize=False)


def aggregate(rows, key):
    values = [float(row[key]) for row in rows if row.get(key) is not None]
    return dict(mean=float(np.mean(values)) if values else None,
                std=float(np.std(values, ddof=1)) if len(values) > 1 else None, n=len(values))


def retrained_classification_metrics(true_labels, predicted_labels, classes):
    """Held-out ROAR/KAR performance; call only with actual retrained predictions.

    Report macro F1 over the declared classes and balanced accuracy over classes
    represented in the held-out labels. Missing classes are explicit.
    """
    if not true_labels or len(true_labels) != len(predicted_labels) or len(set(classes)) != len(classes):
        raise ValueError('Matched non-empty held-out labels and distinct classes required')
    index = {label: i for i, label in enumerate(classes)}
    if any(label not in index for label in [*true_labels, *predicted_labels]):
        raise ValueError('Unknown class in held-out predictions')
    matrix = np.zeros((len(classes), len(classes)), dtype=int)
    for truth, prediction in zip(true_labels, predicted_labels):
        matrix[index[truth], index[prediction]] += 1
    support, predicted = matrix.sum(1), matrix.sum(0)
    tp = matrix.diagonal()
    present = support > 0
    f1 = np.divide(2 * tp, support + predicted, out=np.zeros(len(classes), float), where=(support + predicted) > 0)
    return dict(accuracy=float(tp.sum() / matrix.sum()),
        balanced_accuracy=float(np.mean(tp[present] / support[present])), macro_f1=float(f1.mean()),
        count=len(true_labels), confusion_matrix=matrix.tolist(), classes=list(classes),
        missing_true_classes=[c for c, s in zip(classes, support) if not s])
