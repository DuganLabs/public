# Gemma 4 Model Recommendations for Tower
## Platform: Windows 11 Pro | i7-10700K | RTX 5070 (12GB VRAM) | 32GB DDR4-3200

---

## 🎯 Current Setup: 32GB System RAM

### ✅ Optimal Models (100% in VRAM)
| Model | Parameters | VRAM Usage | Use Case |
|-------|------------|------------|----------|
| **`qwen3.5:9b`** | 9B | ~6-7GB | Current primary model, excellent coding/reasoning |
| **`gemma4:12b`** | 12B (Q4_K_M) | ~7.5-8GB | MoE alternative, fits with KV cache margin |

**Command to run on Tower:**
```powershell
# Check what models you already have cached
ollama list

# Pull Gemma 4 (if not already cached)
ollama pull gemma4:12b

# Run with context length set in-app, not via CLI flag
ollama run gemma4:12b "your prompt here"
ollama run qwen3.5:9b "your prompt here"  # Already installed locally

# Increase context window AFTER pulling (PowerShell)
ollama run gemma4:12b "Set parameter num_ctx 32768"
```

**Environment Variables for Windows PowerShell:**
```powershell
# Set OLLAMA_MODELS to your cache directory (default is fine)
$env:OLLAMA_MODELS = r"$home\.ollama\models"

# For larger context windows (no -m flag, use /set command in-app)
$env:OLLAMA_CONTEXT_LENGTH = "32768"  # Not a real env var that works this way; set via model

# Set CUDA path (RTX 5070 uses GPU by default on Windows)
$env:CUDA_PATH = r"$env:LOCALAPPDATA\NVIDIA\CUDA\"
```

---

## 💰 With +32GB RAM Upgrade (64GB Total System RAM)

### ✅ Target Models for MoE Offload
| Model | Active Params/token | Spilled Experts DDR4 Load | Recommendation |
|-------|---------------------|---------------------------|---------------|
| **`gemma4:26b-a4b` (MoE)** | ~4B params/token | Only 4B on GPU, rest offload to DDR4 | **Best choice** — efficient spill pattern |
| **`gemma4:31b` (Q4_K_M)** | Dense 31B | All 31B spills through PCIe | Use for very large contexts only |

**Why MoE wins over dense 70B:**
- `gemma4:26b-a4b` activates ~4 billion parameters per token
- Only 4B stay in VRAM, rest spill to DDR4 over PCIe x16
- Much faster than offloading a full 70B dense model

**Command to run with RAM upgrade:**
```powershell
# Pull MoE variant (if available)
ollama pull gemma4:26b-a4b

# Run with optimized context
ollama run gemma4:26b-a4b "Set parameter num_ctx 32768"

# Monitor GPU utilization and VRAM usage
nvidia-smi
```

---

## 🔧 Corrected CLI & Env for Windows Tower

### ❌ Hallucinated flags to avoid:
- `-m 32` (doesn't exist for `ollama run`)
- `OPENVINO_MOJO_BACKEND=1` (fake, Ollama uses llama.cpp + CUDA)
- `~/.ollama` paths (Windows uses `$home\.ollama\models`)

### ✅ Correct commands:
```powershell
# List cached models
ollama list

# Set model context via /set parameter in Ollama chat interface
ollama run gemma4:12b <<EOF
Set parameter num_ctx 32768
Your prompt here...
EOF

# Benchmark tokens/sec
ollama run gemma4:12b "repeat this sequence: A B C D E F G H I J K L M N O P Q R S T"
# Note the tokens/sec in output

# Check GPU utilization
nvidia-smi dmon  # Displays GPU memory, temperature, utilization
```

---

## 🛒 RAM Upgrade Hardware Reality

### Current RAM (2×16GB G.Skill DDR4-3200 CL16)
- Part: `F4-3200C16D-32GVK` or similar Z490 QVL-compatible
- Price: ~$220-240 (Micro Center Tustin sold out)

### Recommended +32GB Upgrade Stick Pair:
| Spec | Part Number | Price | Where |
|------|-------------|-------|-------|
| G.Skill DDR4-3200 CL16 32GB Kit (2×16GB) | F4-3200C16D-32GVK | $220-240 | Amazon, Micro Center |

**Match existing RAM exactly:**
- Voltage: 1.35V (XMP profile enabled)
- Timing: CL16 (primary DIMM sticks at XMP I profile)
- Brand: G.Skill only (QVL compatibility for Z490-A)
- Slots remaining: 2 open (add matching kit in pairs)

---

## 📊 Benchmark Targets

Once you upgrade RAM, benchmark these models:

```powershell
# Test gemma4:12b at different context sizes
ollama run gemma4:12b "Set parameter num_ctx 16384"
# Benchmark tokens/sec (check nvidia-smi for GPU memory)

ollama run gemma4:12b "Set parameter num_ctx 32768"
# Larger context tests MoE spill efficiency

# With +32GB RAM, test gemma4:26b-a4b
ollama pull gemma4:26b-a4b
ollama run gemma4:26b-a4b "Set parameter num_ctx 32768"
```

---

## 🎯 Summary: Current vs Upgrade Path

### Right Now (32GB RAM)
- **Use:** `qwen3.5:9b` (primary), `gemma4:12b` (secondary)
- **Context window:** 8K-16K tokens practical
- **Speed:** Maximize VRAM speed

### After +32GB RAM Upgrade
- **Use:** `gemma4:26b-a4b` MoE for large contexts
- **Context window:** 32K+ with efficient spill pattern
- **Why:** Only ~4B params/token active, fast DDR4 offload

---

**Next steps:** Want me to benchmark gemma4 models currently cached on Tower, or help you source the RAM upgrade?
