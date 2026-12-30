# The table of word meanings

People ask for a "name tag"; Rock calls it a "label". This table helps the search find records that use other words for the same thing.

It is a simple list. Each word, or piece of a word, has 128 numbers. Words that are used in the same way have similar numbers. The meaning of a text is the average of its words. The search compares the question with every record this way in about two milliseconds, inside the service, without asking anybody else.

- `tokens.txt`: the 10,347 words and pieces
- `table.bin`: their numbers, one byte each
- `train.py`: how it was made

It starts from [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) by Minish Lab (MIT licence) and learns the language of Rock from this project's own titles, texts, and fact questions. It never sees the questions in `eval/`.

Train it again when the project has a lot of new content:

```
npm run build
uv run meaning/train.py
npm run build && npm run score
```

Keep the new table only if it scores better.
