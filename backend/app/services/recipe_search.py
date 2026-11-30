"""Read-only semantic retrieval across the current recipe and workspace tasks."""
import os
from functools import lru_cache
from pathlib import Path

MODEL = "paraphrase-multilingual-MiniLM-L12-v2"
MODEL_PATH = Path(__file__).resolve().parents[3] / ".models/minilm"
INTENTS = {
    "impact": ("我想动一下工艺条件，帮我找到配方里该改哪里", "修改工艺参数、分析变更影响和验证范围", "find the recipe step or parameter I want to change"),
    "investigate": ("调查生产异常，查清批次偏差的原因", "为什么这批生产出了问题，帮我追溯异常经过", "investigate a batch deviation and its possible causes"),
    "review": ("审核批记录，查看放行门禁与证据缺口", "这批能签字放行吗，哪些记录需要质量复核", "review batch records for release"),
}


class SearchUnavailable(Exception):
    pass


@lru_cache(maxsize=1)
def encoder():
    try:
        import onnxruntime as ort
        from tokenizers import Tokenizer
        folder = Path(os.environ.get("BIO_SEMANTIC_MODEL_DIR", MODEL_PATH))
        tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        tokenizer.enable_truncation(max_length=128)
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        session = ort.InferenceSession(str(folder / "model_quantized.onnx"), options,
                                       providers=["CPUExecutionProvider"])
        return tokenizer, session
    except Exception as exc:
        raise SearchUnavailable("本地语义模型未就绪，可手动选择工艺步骤。") from exc


def embed(text):
    tokenizer, session = encoder()
    import numpy as np
    tokens = tokenizer.encode(text)
    values = {"input_ids": tokens.ids, "attention_mask": tokens.attention_mask,
              "token_type_ids": tokens.type_ids}
    inputs = {item.name: np.array([values[item.name]], dtype=np.int64) for item in session.get_inputs()}
    hidden = session.run(None, inputs)[0][0]
    vector = np.average(hidden, axis=0, weights=tokens.attention_mask)
    return vector / max(np.linalg.norm(vector), 1e-12)


# Cache only reference descriptions, never user queries.
reference_vector = lru_cache(maxsize=256)(embed)


def search_recipe(program, query):
    vector = embed(query)
    def similarity(text):
        return float(vector @ reference_vector(text))

    phases = program["cmc"]["biovia_recipe"]["phases"]
    candidates = []
    for phase in phases:
        descriptions = [phase["param_name"], phase["phase_name"],
                        f'{phase["unit_procedure"]} {phase["operation"]} {phase["param_name"]}']
        # Explain standard unit names in the search index, including common everyday wording.
        if phase["unit"].casefold() == "ph":
            descriptions.append(f'{phase["param_name"].replace("pH", "酸碱度")}，调整这段液体的酸碱程度')
        score = max(map(similarity, descriptions))
        candidates.append({"phase_code": phase["phase_code"], "score": round(score, 4)})
    candidates.sort(key=lambda item: -item["score"])
    routes = sorted(((max(map(similarity, texts)), key) for key, texts in INTENTS.items()), reverse=True)
    score, intent = routes[0]
    if score < 0.38 or score - routes[1][0] < 0.045:
        intent = "clarify"
    return {"model": MODEL, "intent": intent, "candidates": candidates,
            "source_version": program["version"]}


def evidence_matches(program, question, phase):
    """Return source excerpts, keeping original field names and identifiers for inspection."""
    sources = []
    for group, rows, key, fields in (
        ("Recipe", program["cmc"]["biovia_recipe"]["phases"], "phase_code", ("operation", "param_name", "control_system")),
        ("EBR", program["manufacturing"]["steps"], "step_id", ("step_code", "title", "target_param", "status")),
        ("QC", program["qc"]["assays"], "assay_id", ("test_name", "method_code", "status")),
        ("CMC", program["cmc"]["method_qualifications"], "method_id", ("method_name", "sop_code")),
        ("QA", program["qa"]["change_controls"], "cc_id", ("title", "status")),
    ):
        for row in rows:
            excerpt = {name: row[name] for name in fields if name in row}
            sources.append({"type": group, "id": row[key], "fields": excerpt})
    question_vector = embed(question[:200] or phase["param_name"])
    parameter_vector = reference_vector(phase["param_name"])
    operation_vector = reference_vector(phase["unit_procedure"] + " " + phase["operation"])
    for source in sources:
        fields = [reference_vector(str(value)) for value in source["fields"].values() if value]
        def best(vector):
            return max(float(vector @ field) for field in fields)
        source["score"] = round(0.2 * best(question_vector) + 0.4 * best(parameter_vector)
                                + 0.4 * best(operation_vector), 4)
    return [s for s in sorted(sources, key=lambda s: -s["score"])
            if s["id"] != phase["phase_code"] and s["score"] >= 0.45][:4]
