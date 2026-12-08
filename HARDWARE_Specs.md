# System Hardware Inventory
## Generated: 2026-12-06 (November 14 inventory updated)

---

## 🖥️ Tower (Windows PC) - DuganLabs Host
**OS:** Windows 11 Pro  
**Model:** Custom Desktop Build

### Motherboard & Chipset
| Property | Value |
|----------|-------|
| **Make/Model** | ASUS PRIME Z490-A |
| **BIOS Version** | 3401 |
| **Intel ME** | 14.1.79.2540 |

### Memory (RAM)
| Property | Value |
|----------|-------|
| **Total Capacity** | 32 GB |
| **Type** | DDR4-3200 (XMP Profile Enabled) |
| **Modules** | 2 × G.Skill 16GB sticks |
| **Speed** | 3200 MHz |
| **Free Slots** | 2 remaining (4-DIMM motherboard) |
| **Configuration** | 2×16GB in dual-channel mode |

### CPU
| Property | Value |
|----------|-------|
| **Model** | Intel Core i7-10700K |
| **Base Clock** | 3.80 GHz |
| **Cores/Threads** | 8 Cores / 16 Threads |
| **Max Turbo** | 5.0 GHz |

### Graphics Card (GPU)
| Property | Value |
|----------|-------|
| **Model** | NVIDIA GeForce RTX 5070 |
| **VRAM** | 12 GB GDDR6 |
| **PCIe Configuration** | Gen 3 x16 |
| **Resizable BAR** | Enabled |
| **Driver** | Latest Studio/Game Ready drivers |

### Storage
| Property | Value |
|----------|-------|
| **Primary Drive** | PNY CS3140 2TB NVMe SSD |
| **Capacity Used** | ~50% (active) |
| **Secondary Drive** | Inland 512GB NVMe SSD - Missing/Dead |

---

## 🍎 Mac Mini - Status: Sleep Mode
**Note:** Hardware specifications pending wake from sleep.  
WoL MAC address: `b2:54:00:c6:e5:a9`

Once awake, I can pull the full specs via:
```bash
sysctl -n hw.ncpu          # CPU core count
ioreg -l | grep "cpu"      # CPU model info
pmset -g | grep powersource # Power supply details
```

---

## 📋 Upgrades Available (Tower)

### Memory Expansion Options
- **Available slots:** 2 × DIMM slots free
- **Compatible RAM:** DDR4-3200 CL16 (G.Skill Aegis, Ripjaw Z series recommended)
- **Max capacity:** 64GB total possible (2×16 + 2×16 additional sticks)

### Storage Upgrades
- **Secondary NVMe slot available** (Inland drive dead/replaced needed)
- **Drive type:** PCIe Gen 3 x4 M.2 NVMe recommended for Z490 chipset
- **Capacity options:** 500GB - 4TB range commonly compatible

---

*Last updated: December 6, 2026*
