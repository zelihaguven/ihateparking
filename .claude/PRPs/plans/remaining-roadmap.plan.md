# Plan: Kalan işler — doğrulama, master'a alma, paralel açıklar, ROS2, kamera

## Summary
`feat/parallel-wall-end` dalında görselleştirme, duvar ucu paralel yuvaları ve üç dedektör düzeltmesi (1551495) var. Bu düzeltmeler dedektör düzeyinde ölçüldü, ama görev düzeyinde henüz ölçülmedi. Plan dört aşamadan oluşuyor:

| Aşama | İş | Ayrıntı düzeyi |
|---|---|---|
| A | Görev düzeyinde doğrulama, ardından master'a PR | Tam |
| B | Paralel senaryoda kalan 4 `NO_SPACE_FOUND` | Tam |
| C | ROS2 katmanı (PRD yol haritası 4) | Kararlar gerektiriyor |
| D | Kamera ile çizgi algılama | Kararlar gerektiriyor |

## User Story
Bir park sistemi geliştiricisi olarak, yapılan her iyileştirmenin doğru parkı bozmadan ana dala girmesini ve sonraki adımların (ROS2, kamera) hangi sırayla, hangi kararlarla yapılacağını görmek istiyorum. Böylece hiç görülmemiş otoparklarda 0 yanlış park ilkesini koruyarak ilerleyebilirim.

## Problem → Solution
Şu anki durum:
- Dedektör düzeltmeleri ölçülmüş ama görev düzeyinde doğrulanmamış.
- Dal master'dan ayrı duruyor.
- Paralel senaryoda 4 otopark kaçıyor.
- ROS2 ve kamera yalnızca yol haritasında adı geçen başlıklar.

Hedeflenen durum:
- Doğrulanmış ve master'a alınmış bir dal.
- Teşhis edilmiş ya da düzeltilmiş paralel açıklar.
- ROS2 ve kamera için kararları kullanıcıdan alınmış, uygulanabilir alt planlar.

## Metadata
- **Complexity**: A+B Medium, C Large, D XL (ayrı PRD/plan gerektirir)
- **Source PRD**: `docs/prd.md` (§5 kabul kriterleri, §6 yol haritası)
- **PRD Phase**: yol haritası 3'ün kapanışı (MetaDrive doğrulaması) ve 4 (ROS2)
- **Estimated Files**: A: 3 doküman. B: 1–3 kod dosyası ve test. C: yaklaşık 6 yeni dosya. D: ayrı plan.

---

## UX Design
N/A. Kullanıcı tarafında değişen tek şey C aşamasında ortaya çıkıyor: `ros2 launch` ile çalıştırma (bkz. C).

---

## Mandatory Reading

| Priority | File | Lines | Why |
|---|---|---|---|
| P0 | `docs/progress.md` | "Detector fixes (1551495)" ve "Next steps" | Nerede kalındığı, kullanılmış seed aralıkları |
| P0 | `docs/prd.md` | 46–90 | Kabul kriterleri, ölçüm kuralları (median/p95, paralel yanal, 240 sn park süresi) |
| P0 | `ihateparking/plant.py` | tamamı | `Plant` protokolü: ROS2 sınırı burası olmalı |
| P0 | `ihateparking/mission.py` | `run_mission` (~430–690), `MissionSnapshot`, `main()` (~720–800) | Görev döngüsü, izleyici kancası, benchmark CLI ve özet alanları |
| P1 | `ihateparking/metadrive_bridge.py` | `MetaDrivePlant`, `Pacer`, `TopDownRecorder` | İkinci bir `Plant` uygulamasının örneği (C için birebir şablon) |
| P1 | `ihateparking/slot_detector.py` | `_place_along_kerb`, `_ends_beside_aisle`, `_place_in_run`, `_kerb_row_direction` | Paralel ve sıra yuvası kuralları (B) |
| P1 | `ihateparking/row_lattice.py` | `kerb_profile`, `wall_end_offset`, `snap_to_row` | Bordür ve kafes mantığı (B) |
| P1 | `scripts/eval_detector.py`, `scripts/draw_detection.py`, `scripts/diagnose_failures.py` | tamamı | Teşhis araçları |
| P2 | `ihateparking/stack_contracts.py` | tamamı | ROS2'ye hazırlanmış eski sözleşmeler; görev döngüsü bunları kullanmıyor |
| P2 | `docs/metadrive.md` | tamamı | MetaDrive kurulumu, macOS çoklu örnekleme notu |

## External Documentation

| Topic | Source | Key Takeaway |
|---|---|---|
| ROS2 Jazzy/Humble Docker | docs.ros.org (osrf/ros resmi imajları) | Mac'te yerel ROS2 yok; Linux konteyneri gerekiyor. `rclpy` 3.12 ile Jazzy, 3.10 ile Humble. |
| `sensor_msgs/LaserScan`, `nav_msgs/Odometry`, `sensor_msgs/Imu`, `ackermann_msgs/AckermannDriveStamped` | ROS2 mesaj tanımları | `LidarScan` (`angles`, `ranges`, `hits`) → `LaserScan` (`angle_min`, `angle_increment`, `ranges`, `range_max`); odometri → `Odometry.twist`, jiroskop → `Imu.angular_velocity.z`, komut → Ackermann (direksiyon + hız). |

C aşamasına başlamadan önce sürüm ve mesaj alanları resmi dokümandan yeniden doğrulanmalı. Bu plan yazılırken web araştırması yapılmadı.

---

## Patterns to Mirror

### NAMING_CONVENTION
// SOURCE: ihateparking/slot_detector.py (sabitler ve özel fonksiyonlar)
```python
AISLE_ON_M = 2.0  # the aisle runs on past the closing car's far end
END_CAR_STRIP_M = 4.0  # along each end car, from the bay's end
def _ends_beside_aisle(grid, states, candidate, vehicle) -> bool:
```
Birimli `UPPER_SNAKE` sabitler (`_M`, `_S`, `_DEG`), yanlarında kısa yorum. Modül içi yardımcılar `_snake`.

### ERROR_HANDLING
// SOURCE: ihateparking/mission.py:run_mission
```python
if config.localization not in LOCALIZATION_MODES:
    raise ValueError(f"unknown localization {config.localization!r}; expected one of {LOCALIZATION_MODES}")
```
Algılama başarısızlığı istisna fırlatmaz, `None` döner: "bulamadım" yanlış yer bulmaktan iyidir.

### LOGGING_PATTERN
// SOURCE: ihateparking/mission.py:run_mission
```python
log("reject", f"bay candidate at ({candidate.center[0]:.1f}, {candidate.center[1]:.1f}) has no route yet")
```
`logging` kullanılmıyor. Görev olayları `MissionEvent(kind, message)` olarak tutuluyor, betikler `print` ediyor.

### PLANT_PATTERN (C için şablon)
// SOURCE: ihateparking/metadrive_bridge.py:MetaDrivePlant
```python
class MetaDrivePlant:
    def __init__(self, lot, lidar=LidarConfig(...), recorder=None, pacer=None): ...
    def true_pose(self) -> Pose: ...
    def scan(self) -> LidarScan: ...
    def apply(self, steering: float, speed: float) -> bool: ...
    def odometry(self) -> tuple[float, float, float | None]: ...
    def evaluate(self, pose: Pose) -> dict: ...
```
Ağır bağımlılık (metadrive, cv2, panda3d) yalnızca fonksiyon içinde import edilir. Böylece ana paket bu bağımlılıklar olmadan da yüklenir (`tests/test_metadrive_bridge.py::test_imports_without_metadrive...`).

### TEST_STRUCTURE
// SOURCE: tests/test_perception_mission.py:SlotDetectorTests
```python
for seed in (8061, 11063, 12144, 12014, 13036):
    lot, grid = _aisle_sweep(seed, half_m=30.0)
    for candidate in detect_slots(grid, lot.vehicle):
        verdicts = [evaluate_parking(lot, candidate.goal(h, lot.vehicle)) for h in candidate.headings()]
        with self.subTest(seed=seed, center=candidate.center):
            self.assertTrue(any(v["in_bay"] for v in verdicts), verdicts[0])
```
Testler `unittest`, pytest ile koşuyor. Her regresyon testi seed numarasını ve nedenini yorumda belirtiyor.

---

## Files to Change

| File | Action | Justification |
|---|---|---|
| `docs/progress.md` | UPDATE | A ve B ölçüm sonuçları |
| `docs/prd.md` | UPDATE | Kabul tablosunda yeni ölçüm (A) |
| `docs/benchmarks/*_<commit>.json` | CREATE | Ham sonuçlar (A, B) |
| `ihateparking/slot_detector.py` / `row_lattice.py` | UPDATE (B, teşhise bağlı) | Kalan paralel açıklar |
| `tests/test_perception_mission.py` | UPDATE (B) | Regresyon testleri |
| `ros2/` (yeni paket) | CREATE (C) | `ros2_plant.py`, `sim_bridge_node.py`, launch, Dockerfile |
| `docs/ros2.md` | CREATE (C) | Kurulum ve çalıştırma |

## NOT Building
- Kamera algılamasının kendisi (D yalnızca karar ve ayrı plan çıkarır).
- CARLA (2026-10-26 kararı).
- `stack_contracts.py`'nin görev döngüsüne bağlanması. C, `Plant` sınırını kullanır; sözleşmeler dokunulmadan kalır.
- 12144'teki "4 m'den uzun dış hat = duvar" kuralının gevşetilmesi (yanlış park riski).
- Master'a doğrudan push. Her birleştirme PR üzerinden ve kullanıcı onayıyla yapılır.

---

## Step-by-Step Tasks

### Aşama A — Görev düzeyinde doğrulama ve master'a alma

#### Task A1: Dört ölçümü 1551495+ üzerinde koş
- **ACTION**: Mac uyumayacakken (yaklaşık 1,5–2 saat) dört ölçümü sırayla, arka planda çalıştır. Her biri ayrı log ve JSON dosyasına yazsın.
- **IMPLEMENT**:
  ```bash
  R=$(git rev-parse --short HEAD)
  .venv/bin/python -m ihateparking.mission --benchmark 6000:6120 --localization scan_matching --workers 10 --json artifacts/mission/dev_$R.json > artifacts/mission/dev_$R.log 2>&1
  .venv/bin/python -m ihateparking.mission --benchmark 9000:9060 --scenario parallel --localization scan_matching --workers 10 --json artifacts/mission/parallel_$R.json > artifacts/mission/parallel_$R.log 2>&1
  .venv-metadrive/bin/python scripts/metadrive_mission.py --localization scan_matching $(seq 101 140) > artifacts/metadrive/md40_$R.log 2>&1
  .venv/bin/python -m ihateparking.mission --benchmark 7900:8000 --localization scan_matching --workers 10 --json artifacts/mission/acceptance_$R.json > artifacts/mission/acceptance_$R.log 2>&1
  ```
- **GOTCHA**:
  - zsh'ta `for a in "x y"` kelimelere bölünmez. Komutları ayrı yaz.
  - Mac uyursa ya da oturum kapanırsa koşu ölür. Kısmi log sonuç sayılmaz.
  - 7900–7999'a bakarak hiçbir ayar yapılmaz.
- **VALIDATE**: Her JSON'un `summary` alanında aşağıdaki eşikler sağlanmalı. Bir eşik tutmazsa A2'ye geçilmez; önce teşhis edilir.

  | Ölçüm | Eşik |
  |---|---|
  | `parked_in_wrong_place` | 0 |
  | `collisions` | 0 |
  | Geliştirme kümesi | ≥ 119/120 |
  | Paralel senaryo | ≥ 55/59 |
  | MetaDrive | boşluklu otoparkların hepsine park, 0 temas |
  | Kabul ölçümü | ≥ %95; konum hatası p95 ≤ 45 cm; eksen p95 ≤ 10°; `max_park_time_s` ≤ 240; `min_overlap` ≥ 0,8 |

#### Task A2: Sonuçları kaydet
- **ACTION**: JSON'ları `docs/benchmarks/` altına kopyala. `docs/progress.md` ve `docs/prd.md` kabul tablosunu güncelle. Commit ve push et.
- **MIRROR**: Önceki "Release check before merging to master (08f6bb0)" bölümünün tablo biçimi.
- **GOTCHA**:
  - Commit'ten önce `pytest` geçmeli.
  - `progress.md`'ye "kullanılan kabul seed'leri artık 7000–7999" notunu ekle.
- **VALIDATE**: `git log -1` ve `git status` temiz.

#### Task A3: PR aç (kullanıcı onayı ile)
- **ACTION**: Kullanıcıya sonuç tablosunu gösterip onay iste. Onay gelirse aşağıdaki komutla PR aç, sonra `ccd_pr` araçlarıyla PR'ı bağla.
  ```bash
  gh pr create --base master --head feat/parallel-wall-end
  ```
- **IMPLEMENT**: PR gövdesinde şu bölümler olsun: Summary (görselleştirme, paralel duvar ucu, dedektör düzeltmeleri, macOS pencere düzeltmesi), Results tablosu, Test plan. Gövde `🤖 Generated with [Claude Code](https://claude.com/claude-code)` satırıyla bitsin.
- **GOTCHA**:
  - Otomatik birleştirme açılmaz.
  - Birleştirmeyi kullanıcı ister.
  - Repoda CI yok.
- **VALIDATE**: `mcp__ccd_pr__get_status` → `MERGEABLE`.

### Aşama B — Paralel senaryoda kalan 4 başarısızlık

#### Task B1: Teşhis
- **ACTION**: Başarısız otoparkların her biri için şunları çıkar ve nedenini sınıflandır:
  - Detektör çizimi: `scripts/draw_detection.py <seed> parallel`.
  - Görev videosu: `scripts/diagnose_failures.py` ya da yerleşik sim için `MissionSnapshot` izleyicisi.

  | Neden | Açıklama |
  |---|---|
  | (a) tespit yok | Bay hiç bulunmadı |
  | (b) tespit var, rota yok | Bay bulundu ama `reject … no route` |
  | (c) keşif görmedi | Araç bayın olduğu yeri hiç görmedi |
- **IMPLEMENT**: Başarısız seed'ler 1551495'teki `parallel_*.json` dosyasından alınır. be69ac4'teki liste: 9005, 9016, 9027, 9031, 9046; 9016'da hiç boş yuva yok.
- **VALIDATE**: `docs/progress.md` altına seed başına bir satır teşhis.

#### Task B2: Nedene göre düzelt
- **ACTION**: Yalnızca kesinliği koruyan düzeltmeler yap. Yeni her kural, nedenini (seed numarasıyla) yorumda belirtmeli.
- **MIRROR**: `_ends_beside_aisle` (kanıt tabanlı, sıra düzeyinde kontrol).
- **GOTCHA**:
  - (b) türü için önce `_parallel_staging` (`STAGING_AHEAD_M`, `STAGING_LATERAL_M`) incelenmeli.
  - Planlayıcı payları (`collision_margin_m=0.15`, `explore_margin_m=0.30`) her yerde büyütülmez; bu, sim'de yanlış park üretmişti.
- **VALIDATE**:
  - `scripts/eval_detector.py` ile 6000–6119, 8000–8199, 11000–14299 ve paralel 9000–9299 kümelerinde false = 0.
  - Ardından taze bir kümede ölçüm: karışık 15000–15299, paralel 9300–9399.
  - Ardından görev düzeyinde paralel 9000–9059 ve geliştirme 6000–6119.
  - Düzeltilen her seed için `tests/test_perception_mission.py`'ye bir regresyon testi.

### Aşama C — ROS2 katmanı (başlamadan önce kullanıcı kararları gerekli)

**Kullanıcıya sorulacaklar:**
1. ROS2 dağıtımı: Jazzy (Ubuntu 24.04, Python 3.12, proje sürümüyle aynı) mı, Humble (22.04, Python 3.10) mı? Öneri: Jazzy.
2. Çalıştırma ortamı: Docker Desktop kurulu mu, kurulabilir mi? Mac'te yerel ROS2 yok.
3. İlk hedef: yalnızca "algoritma ROS2 düğümü olarak çalışsın, verisi yerleşik sim'den gelsin" mi, yoksa MetaDrive'ı da ROS2 üzerinden mi bağlayalım? Öneri: önce yerleşik sim.

#### Task C1: Mimari
- **Approach**: Görev döngüsünün dünyaya tek temas noktası `Plant` (`scan`, `odometry`, `apply`, `vehicle`, `dt`). ROS2 katmanı iki düğümden oluşur:
  - `parking_node`: `run_mission`'ı `ROS2Plant` ile çalıştırır.
    - `/scan` (LaserScan), `/odom` (Odometry) ve `/imu` (Imu) konularını dinler.
    - `/cmd_ackermann` konusuna komut yayınlar.
    - `/mission/state` konusuna `MissionSnapshot` özetini yayınlar.
  - `sim_bridge_node`: `SimPlant`'ı sarar. Komutu alır, sim'i bir `dt` ilerletir, sensörleri yayınlar.
- **Alternatives**: `stack_contracts` üzerinden gitmek. Reddedildi, çünkü görev döngüsü onları kullanmıyor. İkinci bir eşleme katmanı eklemek hata alanı açar.
- **GOTCHA**:
  - `run_mission` senkron bir döngü, ROS2 ise asenkron. `ROS2Plant.apply()` komutu yayınlayıp bir sonraki `/odom` ve `/scan` gelene kadar `rclpy.spin_once` ile beklemeli.
  - Bu kilitli adım (lock-step) modu yalnızca simülasyon içindir. Gerçek araçta zaman damgalı tampon gerekir; o ayrı bir iştir.
  - `true_pose()` ve `evaluate()` gerçek araçta yoktur. ROS2Plant'ta `true_pose` tahmini konumu döndürmeli, `evaluate` `{}` dönmeli. Değerlendirme sim tarafında yapılmalı.

#### Task C2–C5 (kararlardan sonra ayrıntılandırılacak)
- **C2**:
  - `ros2/ihateparking_ros/ros2_plant.py` ve `LidarScan`↔`LaserScan` dönüşüm fonksiyonları.
  - Dönüşümler saf Python olmalı ki ROS2 olmadan test edilebilsin (`tests/test_ros2_conversions.py`).
- **C3**: `sim_bridge_node.py` ve `parking_node.py`, ayrıca `launch/sim_parking.launch.py`.
- **C4**:
  - `ros2/Dockerfile` (`osrf/ros:<distro>-desktop` ya da `ros:<distro>-ros-base` ile `pip install -e .`).
  - Ek olarak `compose.yaml`'a bir servis.
- **C5**: `docs/ros2.md` ve doğrulama.
- **VALIDATE**:
  - Konteynerde 10 otoparkta `ros2 launch` ile görev çalışmalı.
  - Sonuçlar aynı seed'lerde ROS2'siz `run_mission` ile birebir aynı olmalı (çıktı, süre, mesafe). Böylece katmanın davranışı değiştirmediği kanıtlanır.

### Aşama D — Kamera ile çizgi algılama (ayrı PRD)

**Gerekçe**: PRD §5'e göre konum hatası tabanı (yaklaşık 20 cm) ve seyrek otoparklar ancak çizgileri görerek aşılabilir.

**Açık sorular** (kullanıcıyla `/prp-prd` ile netleştirilmeli):
1. Görüntü kaynağı:
   - Yerleşik sim'de çizgi yok. Yuva çizgilerini kuşbakışı bir "kamera" görüntüsüne çizen sentetik bir sensör eklemek gerekir.
   - MetaDrive park yerinde çizgiler var, ancak bu Mac'te ekransız kamera sorunlu. Pencereli açılıyor ama ekransız açılmadı.
2. Yöntem:
   - Klasik yöntem (kuşbakışı dönüşüm ve çizgi tespiti) mi?
   - Öğrenilmiş yöntem mi? Etiketli veri gerekir.
3. Birleştirme: çizgi tespiti LiDAR yuvasını yalnızca doğrulasın ve ince ayar mı yapsın, yoksa tek başına yuva da üretebilsin mi?

**Önerilen ilk adım**:
- Yerleşik sim'e çizgi çizen sentetik bir kuşbakışı kamera ekle.
- LiDAR yuvasının merkezini çizgilere göre düzelt.
- Hedef: konum hatası medyanını 13 cm'den 5 cm'nin altına indirmek, kesinlik %100 kalacak.

---

## Testing Strategy

### Unit Tests

| Test | Input | Expected Output | Edge Case? |
|---|---|---|---|
| B regresyonları | Düzeltilen paralel seed'ler | Doğru bay bulunur, yanlış tespit yok | evet |
| C dönüşümler | `LidarScan` (360 ışın, isabetsizler) | `LaserScan` ve geri dönüşümde eşit | isabetsizler `range_max` olmalı |
| C kilitli adım | Sahte yayıncı ile `ROS2Plant.apply` | Bir `dt` sonra güncellenmiş odometri | mesaj gecikmesi ya da zaman aşımı |

### Edge Cases Checklist
- [ ] Boş yuvası olmayan otopark (`NO_SPACE_FOUND` beklenir, yanlış park değil)
- [ ] ROS2 konusu gelmezse zaman aşımı → `GUARD_STOP` benzeri güvenli dur
- [ ] Mac uykusu ya da oturum kapanması ölçümleri keser (A1)

---

## Validation Commands

### Unit Tests ve Full Test Suite
```bash
.venv/bin/python -m pytest -q
```
EXPECT: Hepsi geçer (şu an 105 geçti, 3 atlandı).

### Detector Precision
```bash
.venv/bin/python scripts/eval_detector.py 14000 14300
```
EXPECT: `false 0`. Aynı kontrol 6000–6120, 8000–8200, 11000–14300 ve `9000 9300 parallel` için de çalıştırılır.

### Mission Benchmarks
Komutlar Task A1'de. EXPECT: A1'deki eşikler.

### Manual Validation
- [ ] `--window` ile 101 numaralı otopark kullanıcının Mac'inde açılır (`git pull` sonrası).
- [ ] PR açıklaması sonuç tablosunu içerir.

---

## Acceptance Criteria
- [ ] A: dört ölçüm A1 eşiklerinde, sonuçlar commit'li, PR açık (kullanıcı onaylı)
- [ ] B: kalan paralel başarısızlıkların her biri teşhisli; düzeltilenler testli; kesinlik %100
- [ ] C: kararlar alınmış; ROS2 ile ve ROS2'siz koşular aynı sonucu veriyor
- [ ] D: ayrı PRD yazılmış
- [ ] Her aşamada 0 yanlış park ve 0 çarpışma

## Completion Checklist
- [ ] Sabitler birimli ve yorumlu
- [ ] Yeni kurallar nedenlerini seed numarasıyla yazıyor
- [ ] Ağır bağımlılıklar fonksiyon içinde import ediliyor
- [ ] Her commit'ten önce `pytest` geçiyor; commit sonrası push
- [ ] `docs/progress.md` güncel

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Daha çok bulunan yuva (+%10–15) görevde yeni bir yanlış park açar | Orta | Yüksek | A1 kabul ölçümü; bir yanlış park bile çıkarsa PR açılmaz, teşhis edilir |
| Ölçüm Mac uykusuyla kesilir | Yüksek | Düşük | Kullanıcıya önceden süre söylenir; kısmi sonuç kullanılmaz |
| Detektör kümeleri tükeniyor (ayar için kullanılan aralıklar büyüyor) | Orta | Orta | Kullanılan aralıklar `progress.md`'de tutulur; taze aralıklar: 15000+ karışık, 9300+ paralel, 8000+ kabul |
| ROS2 Mac'te çalışmaz, Docker gerekir | Kesin | Orta | C öncesi kullanıcı kararı; dönüşümler saf Python ve testli |
| Kamera sim'i bu Mac'te ekransız çalışmaz | Yüksek | Yüksek | D'de önce yerleşik sim'e sentetik kamera |

## Notes
- **Kullanılmış seed aralıkları:**

  | Kullanım | Aralıklar |
  |---|---|
  | Kabul | 7000–7899; A1 ile 7900–7999 da kullanılmış olacak |
  | Dedektör ayarı | 6000–6119, 8000–8199, 11000–14299, 9000–9299 (paralel) |
  | MetaDrive | 101–140 |
- **Kullanıcının çalışma düzeni:** kendi kopyası `~/Desktop/ihateparking`'te; değişiklikleri `git pull` ile alıyor. Oturumu oraya taşımayı reddetti, tekrar sorulmaz.
- **Kullanıcı tercihleri:** sık commit; doğru park her şeyden önce; sürücü gibi davranış (b) ama hassasiyet önce.
