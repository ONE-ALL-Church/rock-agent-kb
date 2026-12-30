# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "torch", "tokenizers", "safetensors", "huggingface-hub"]
# ///
"""Trains the word-meaning table that lets a search find other words for the same thing.

It starts from potion-base-8M, a small public table by Minish Lab (MIT licence),
and teaches it the language of Rock with this knowledge base's own titles, texts,
and fact questions. It never sees the questions in eval/.

    npm run build && uv run meaning/train.py

It takes about a minute on a laptop and writes tokens.txt and table.bin.
Then run "npm run build && npm run score". Keep the new table only if it scores
better.
"""
import gzip
import json
import random
import re
import sys
import time
from pathlib import Path

import numpy as np
import torch
from huggingface_hub import snapshot_download
from safetensors.numpy import load_file
from tokenizers import Tokenizer

MODEL, REVISION = "minishlab/potion-base-8M", "bf8b056651a2c21b8d2565580b8569da283cab23"
DIMENSIONS = 128
ROUNDS = 40
BATCH = 1024
TEMPERATURE = 0.03
# Pulls every word back to where it started, so that rare words do not run away.
STAY_CLOSE = 0.02
# English words that are kept even when the knowledge base does not use them yet.
COMMON_WORDS = 6000

torch.manual_seed(1)
random.seed(1)
torch.set_num_threads(6)
here = Path(__file__).parent
base = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(snapshot_download(MODEL, revision=REVISION, allow_patterns=["*.json", "*.safetensors"]))

tokenizer = Tokenizer.from_file(str(base / "tokenizer.json"))
tokenizer.no_padding()
tokenizer.no_truncation()
unknown = tokenizer.token_to_id("[UNK]")
start = torch.tensor(next(iter(load_file(base / "model.safetensors").values())).astype(np.float32))


def encode(texts: list[str], most: int = 200) -> list[list[int]]:
    return [[i for i in entry.ids if i != unknown][:most] or [0] for entry in tokenizer.encode_batch(texts, add_special_tokens=False)]


def plain(markdown: str) -> str:
    text = re.sub(r"!?\[([^\]]*)\]\([^)\s]*\)", r"\1", markdown)
    return re.sub(r"[ \t]+", " ", re.sub(r"^#{1,6}\s+|\*\*", "", text, flags=re.M)).strip()


# ---- pairs of texts that mean the same thing
with gzip.open(here.parent / "dist/assets/download/rock-kb.jsonl.gz", "rt", encoding="utf-8") as file:
    records = [json.loads(line) for line in file]
questions = {fact["id"]: fact["question"] for fact in map(json.loads, (here.parent / "knowledge/facts.jsonl").read_text(encoding="utf-8").splitlines())}
OWN = ("guide", "fact", "lesson", "recipe", "lava", "page", "model")
pairs: list[tuple[str, str]] = []
texts: list[str] = []
for record in records:
    title, body, kind = record["title"], plain(record["text"])[:900], record["kind"]
    texts.append(f"{title}. {body}")
    if question := questions.get(record["id"]):
        pairs += [(question, f"{title}. {body}")] * 3
    if len(body) > 40 and (kind in OWN or random.random() < 0.5):
        pairs.append((title, body))
    if kind in ("guide", "fact", "lesson"):
        # A sentence of a passage should find the rest of it.
        sentences = [part for part in re.split(r"(?<=[.!?])\s+|\n+", body) if len(part) > 40]
        if len(sentences) > 2:
            one = random.choice(sentences)
            pairs.append((one, f"{title}. " + " ".join(part for part in sentences if part != one)))
print(f"{len(pairs)} pairs from {len(records)} records")

# ---- training: each text should be closer to its own partner than to all others in the batch
left, right = encode([pair[0] for pair in pairs]), encode([pair[1] for pair in pairs])
table = torch.nn.Parameter(start.clone())
optimizer = torch.optim.Adam([table], lr=2e-3)


def average(batch: list[list[int]]) -> torch.Tensor:
    flat = torch.tensor([i for text in batch for i in text])
    offsets = torch.tensor(np.cumsum([0] + [len(text) for text in batch[:-1]]))
    return torch.nn.functional.normalize(torch.nn.functional.embedding_bag(flat, table, offsets, mode="mean"), dim=1)


order, began = list(range(len(pairs))), time.time()
for round_ in range(ROUNDS):
    random.shuffle(order)
    losses = []
    for at in range(0, len(order) - BATCH, BATCH):
        chosen = order[at : at + BATCH]
        likeness = average([left[i] for i in chosen]) @ average([right[i] for i in chosen]).T / TEMPERATURE
        target = torch.arange(BATCH)
        loss = (torch.nn.functional.cross_entropy(likeness, target) + torch.nn.functional.cross_entropy(likeness.T, target)) / 2 + STAY_CLOSE * ((table - start) ** 2).sum(1).mean()
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        losses.append(loss.item())
    print(f"round {round_ + 1} of {ROUNDS}, loss {np.mean(losses):.3f}, {time.time() - began:.0f} s", flush=True)

# ---- make it small: fewer words, 128 numbers, one byte each
weights = table.detach().numpy()
used = np.zeros(len(weights), int)
encoded = encode(texts + list(questions.values()), 10_000)
for ids in encoded:
    used[list(set(ids))] += 1
numbers = np.arange(len(weights))
first_word = tokenizer.token_to_id("the")
keep = np.where((used >= 2) | ((numbers >= first_word) & (numbers < first_word + COMMON_WORDS)))[0]
vectors = np.stack([weights[ids].mean(0) for ids in encoded[: len(texts)]])
vectors /= np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-9)
directions = np.linalg.svd(vectors.T @ vectors)[0][:, :DIMENSIONS]
small = (weights @ directions)[keep]
# One scale for the whole table keeps the average of several words right.
small = np.clip(np.round(small / np.percentile(np.abs(small), 99.95) * 127), -127, 127).astype(np.int8)
names = {number: name for name, number in tokenizer.get_vocab().items()}
(here / "tokens.txt").write_text("\n".join(names[int(number)] for number in keep), encoding="utf-8")
small.tofile(here / "table.bin")
print(f"kept {len(keep)} word pieces, {small.nbytes // 1024} KB")
