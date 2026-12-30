# shared/

The agreement between the two halves. It holds no application code.

| File | What it is |
|---|---|
| `API.md` | The contract, in words |
| `zones.json` | Site map, zone names and safety limits |
| `schemas/` | The same contract in a form code can check |
| `examples/` | Real-looking messages. Use them in your fake version of the other half |
| `check_examples.py` | Checks that the examples match the schemas |

## Using it

- **Adish:** your drone API's answers should pass the matching schema.
- **Sara:** build your fake drone from `examples/`, then swap in the real address on joining day.

```
pip install jsonschema
python shared/check_examples.py
```

## Changing it

1. Agree on the change by message or on your daily call.
2. Make a branch called `shared/short-description`.
3. Change `API.md`, `schemas/` and `examples/` together.
4. Open a pull request. The other person approves it.
5. Both of you merge `main` into your own branch.
