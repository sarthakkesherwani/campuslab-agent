# CampusLab Agent

CampusLab Agent reviews software license requests for student project teams. It checks seat availability, calculates the annual cost from a sample catalog, retrieves the relevant policy passages, and shows when a person needs to sign off. The CLI reports the reasons, policy excerpts and an ordered tool trace.

## Browser demo

Edit the annual budget or the number of seats, run a review, and inspect the policy evidence and tool trace. The browser demo runs the same Python rules as the offline CLI.

To launch it locally, run this from the repository root and open [http://localhost:8000](http://localhost:8000).

```sh
python3 web_server.py
```

## Command-line demo

Requires Python 3.10 or newer. The default demo runs offline with Python's standard library.

```sh
git clone https://github.com/sarthakkesherwani/campuslab-agent.git
cd campuslab-agent
python3 campuslab.py
python3 campuslab.py --scenario cloud-data-review
python3 campuslab.py --request example-request.json --json
```

On Windows, use `py -3` in place of `python3`.

| Scenario | Annual cost | Outcome |
| --- | ---: | --- |
| `developer-tools` | ₹2,400 | Ready for review against a ₹3,000 budget |
| `tight-budget` | ₹3,600 | Over the ₹3,000 budget |
| `cloud-data-review` | ₹1,080 | Data steward sign-off for external data processing |
| `budget-owner-review` | ₹7,200 | Budget owner sign-off above ₹5,000 |
| `seat-shortage` | ₹21,600 | Nine seats requested and six available |
| `unknown-plan` | Unavailable | Vendor plan code needs clarification |

## Run the model-driven agent

Install [Ollama](https://ollama.com/download), start it, and pull a [tool-capable local model](https://ollama.com/library/qwen3:4b). The default model is Qwen3 4B. Its download is about 2.5 GB.

```sh
ollama pull qwen3:4b
python3 campuslab.py --mode ollama --scenario cloud-data-review
```

The offline mode runs a deterministic sequence. In Ollama mode, the local model chooses which functions to call and can retry when a tool reports missing evidence. Both paths use the same review rules and report format.

```mermaid
flowchart TD
    A["Validated license request"] --> B["Ollama or offline rules"]
    B --> C["Catalog and policy tools"]
    C --> D["Evidence gate"]
    D -->|Missing evidence| B
    D -->|Complete| E["Cited review and tool trace"]
```

| Tool | Role |
| --- | --- |
| `lookup_license` | Read the price and seat availability for a submitted plan code |
| `read_policy` | Return the identified policy passage |
| `check_budget` | Compute annual cost from submitted seat counts and catalog prices |
| `finish_review` | Produce the deterministic review after all required evidence has been gathered |

The model can make up to eight requests and sixteen tool calls. A run that exhausts those limits returns `incomplete_review`. The final status comes from the Python rules, and any real purchasing or license assignment remains with a human. Catalog prices, seat availability and policy passages are fictional. Ollama mode connects to a local service at `127.0.0.1:11434`.

## Reproduce the checks

```sh
python3 campuslab.py --evaluate
python3 -m unittest discover -s tests -v
```

The evaluation checks the six bundled offline scenarios. The unit suite also covers budget arithmetic, unknown plan handling, sign-off evidence, rejected tool arguments, recovery on a simulated Ollama response, and stop limits. Live model behavior depends on the installed model.

Reference for the model adapter [Ollama tool calling](https://docs.ollama.com/capabilities/tool-calling).
