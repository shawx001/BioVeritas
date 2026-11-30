"""Install pinned, checksum-verified local semantic model files."""
import hashlib
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen
from shutil import copyfileobj

BASE = "https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900/"
FILES = {
    "tokenizer.json": "b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441",
    "onnx/model_quantized.onnx": "66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc",
}
folder = Path(__file__).resolve().parents[2] / ".models/minilm"
folder.mkdir(exist_ok=True, parents=True)
for name, expected in FILES.items():
    path = folder / Path(name).name
    if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == expected:
        continue
    with NamedTemporaryFile(dir=folder, delete=False) as temp:
        tmp = Path(temp.name)
        try:
            with urlopen(BASE + name, timeout=90) as response:
                copyfileobj(response, temp)
            temp.flush()
            if hashlib.sha256(tmp.read_bytes()).hexdigest() != expected:
                raise ValueError(f"Checksum mismatch for {name}")
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
