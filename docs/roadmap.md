# ihateparking — Yol haritası

Bu belge projenin hangi adımlardan geçtiğini, her adımın **neden** yapıldığını ve **sonucunun ne olduğunu** tek yerde toplar. Hedefler ve bağlayıcı kabul kriterleri [prd.md](prd.md) dosyasındadır. Her ölçümün ayrıntısı [progress.md](progress.md) dosyasında, ham sonuçlar [benchmarks/](benchmarks/) klasöründe.

**Değişmeyen kural:** her adımda en üst öncelik doğru parktır: 0 yanlış park, 0 çarpışma, ≥ %95 başarı. Bu kriterleri bozan bir özellik, ne kadar kazanç getirirse getirsin eklenmez.

## Genel görünüm

```mermaid
flowchart TD
    V1["Aşama 0 · v1 laboratuvar<br/>13–17 Eki<br/>Verilen yuvaya park, web sitesi, MPC"]
    PRD["PRD onaylandı<br/>20 Eki<br/>Hiç görülmemiş otopark, yalnızca kendi sensörü"]
    S1["Adım 1 · Başarı oranı<br/>20–22 Eki<br/>%74 → 99/100"]
    S2["Adım 2 · Konum tahmini<br/>25 Eki–1 Kas<br/>Odometri + LiDAR eşleme, 100/100"]
    S3["Adım 3 · MetaDrive 3-D<br/>1–2 Kas<br/>Jiroskop, paylar, 29/29"]
    R1["Sürüm kontrolü · PR 1<br/>2 Kas<br/>Kabul 97/100, 0 yanlış"]
    P["Paralel park ve duvar ucu<br/>25 Eki–4 Kas<br/>6/59 → 55/59"]
    VIS["Görselleştirme<br/>4 Kas<br/>3-D pencere, aracın bildikleri"]
    R2["Sürüm kontrolü · PR 2<br/>20 Ara<br/>Kabul 97/100, 0 yanlış"]
    NEXT["Bundan sonra<br/>B · paralel kayıplar, sıra uçları, planlama süresi<br/>C · ROS2 · D · kamera · E · hareketli engeller<br/>F · zor koşullar · G · gerçek kayıtlar · H · küçük gerçek araç"]

    V1 --> PRD --> S1 --> S2 --> S3 --> R1
    S2 --> P --> R2
    R1 --> R2
    S3 --> VIS --> R2
    R2 --> NEXT

    classDef done fill:#d8f0dc,stroke:#2e7d32,color:#1b3d1f
    classDef next fill:#fff4d6,stroke:#b7791f,color:#4a3300
    class V1,PRD,S1,S2,S3,R1,P,VIS,R2 done
    class NEXT next
```

Yeşil: tamamlandı. Sarı: sıradaki işler, ayrıntısı [Bundan sonra](#bundan-sonra) bölümünde.

## Başarı oranının gelişimi

Her satır, o tarihteki sürümün **hiç görülmemiş** otoparklarda bir kez koşulmuş kabul ölçümüdür. Bu otoparklara bakılarak hiçbir ayar yapılmaz.

| Tarih | Konum bilgisi | Otoparklar | Park | Yanlış park | Çarpışma |
|---|---|---|---|---|---|
| 20 Eki | kusursuz | 5000–5099 | 74/100 | 1 | 0 |
| 22 Eki | kusursuz | 7000–7099 | 99/100 | 0 | 0 |
| 29 Eki | tahmin | 7100–7199 | 98/100 | 0 | 0 |
| 1 Kas | tahmin | 7200–7299 | 94/100 | 0 | 0 |
| 1 Kas | tahmin | 7300–7399 | 100/100 | 0 | 0 |
| 2 Kas | tahmin | 7500–7599 | 97/100 | 0 | 0 |
| 2 Kas | tahmin | 7600–7699 | 96/100 | 0 | 0 |
| 2 Kas | tahmin | 7800–7899 | 97/100 | 0 | 0 |
| 20 Ara | tahmin | 7900–7999 | 97/100 | 0 | 0 |
| 26 Ara | tahmin | 16000–16099 | 99/100 | 0 | 0 |

İlk satır PRD öncesi başlangıç ölçümü. Diğer satırlar 0 yanlış parkla biten kabul ölçümleri. Arada iki kabul ölçümünde birer yanlış park çıktı (7400–7499'da 7474, 7700–7799'da 7760). Ayrıca 7100–7199 kusursuz konumla yeniden koşulunca bir yanlış park çıktı (7154). Üçünde de kod düzeltildi ve sonraki kabul ölçümü **yeni**, hiç kullanılmamış otoparklarda yapıldı.

## Adım adım: ne, neden, ne oldu

### Aşama 0 — v1 laboratuvar (13–17 Ekim)

- **Ne:** Yuvası önceden verilen bir otoparkta Hybrid A* + Reeds-Shepp planlama ve takip kontrolü. Tarayıcıda tekrar oynatma, Manus'ta yayımlanan web laboratuvarı, MPC deneyleri, sentetik algı hattı.
- **Neden:** Planlama ve kontrolün tek başına güvenilir olduğunu göstermek.
- **Sonuç:** Altı manevra türünde 600 denemede 598 park, 0 çarpışma. Ama araç yuvayı kendisi bulmuyordu; asıl sorun çözülmemişti.

### PRD (20 Ekim)

- **Ne:** Hedef değişti: araç **hiç görmediği** otoparka girer, yalnızca kendi LiDAR'ıyla haritasını çıkarır, gerçekten boş bir yuvayı bulur ve park eder. Bulamazsa durup nedenini söyler.
- **Neden:** Gerçek hayattaki sorun bu. Ezberlenmiş harita ya da önceden verilmiş yuva listesi gerçek bir otoparkta yok.
- **Sonuç:** Kabul kriterleri bağlayıcı hale geldi. Başlangıç ölçümü %74 park ve 1 yanlış park.

### Adım 1 — Başarı oranı (20–22 Ekim)

- **Ne:** Yuvayı iki komşu aracın ortasına yerleştirmek, açılı sıralarda yuva bulmak, boş yuva dizilerini sıra düzeninden (row lattice) çıkarmak, sıkışınca güvenli alana kurtarma manevrası (F8).
- **Neden:** Kayıpların çoğu "boş yer bulunamadı" idi: araç boş yeri ya görmüyor ya da kabul etmiyordu. Merkez hatası da hedef seçiminden geliyordu, takipten değil.
- **Sonuç:** Hiç görülmemiş 7000–7099'da **99/100**, 0 yanlış park.

### Adım 2 — Konum tahmini (25 Ekim–1 Kasım)

- **Ne:** Araca kusursuz konum verilmesi bırakıldı. Gürültülü tekerlek ve direksiyon odometrisi eklendi, her taramada LiDAR haritaya eşlenerek tahmin düzeltildi.
- **Neden:** Gerçek araç nerede olduğunu kesin bilmez. Yalnız odometriyle tahmin 10 m'ye kadar kayıyordu.
- **Sonuç:** Tahmin hatası medyan 5 cm. Üç kabul ölçümü 98, 94 ve 100/100 çıktı, hepsinde 0 yanlış park; gerçek oran %95–99 aralığında. Konum hatasının tahminden değil yuva merkezinin belirsizliğinden geldiği ölçüldü: yuva çizgileri LiDAR'da görünmüyor. Bu yüzden konum hatası hedefi medyan 20 → 25 cm, p95 40 → 45 cm olarak güncellendi (1 Kasım).

### Adım 3 — MetaDrive 3-D simülatörü (1–2 Kasım)

- **Ne:** Aynı algoritma değiştirilmeden MetaDrive'da çalıştırıldı. Algoritma dünyayla yalnızca `Plant` arayüzü üzerinden konuşuyor.
- **Neden:** Yerleşik simülatörün gizlediği zayıflıkları görmek. CARLA bu Mac'te çalışmadığı için kullanılmadı (26 Ekim kararı).
- **Sonuç:** MetaDrive üç zayıflık gösterdi ve hepsi düzeltildi. İlki yön tahminiydi: jiroskop eklendi. İkincisi engellere bırakılan paydı: keşifte 0,30 m, parkta 0,15 m oldu. Üçüncüsü yuvayı arka kenara çekme kuralıydı: artık yalnızca kendisine dik bir arka kenar varsa çekiyor. Araçlar arasında boşluğu olan 29 otoparkın 29'unda park etti, 0 temas.

### Sürüm kontrolü ve PR #1 (2 Kasım)

- **Ne:** `master`'a almadan önce yeni otoparklarda kabul ölçümü.
- **Neden:** 7700–7799'da bir yanlış park çıktı (7760): park planı yuvaya 16° açıyla bitiyordu.
- **Sonuç:** Park planının yuvanın hedefine 0,25 m / 5° içinde bitmesi şartı eklendi. Yeni otoparklarda (7800–7899) 97/100, 0 yanlış. [PR #1](https://github.com/zelihaguven/ihateparking/pull/1) birleştirildi.

### Paralel park ve duvar ucu (25 Ekim–4 Kasım)

- **Ne:** Yalnızca paralel sıralardan oluşan ayrı bir test kümesi (9000–9059) açıldı. Sıranın duvar ucundaki yuvaya, bir sürücünün yapacağı gibi park etmek eklendi.
- **Neden:** Kabul ölçümlerinde araç neredeyse hiç paralel park etmiyordu. Paralel park ayrıca sınanmadıkça zayıf kalacaktı.
- **Sonuç:** 6/59'dan 55/59'a, 0 yanlış park. İlk dört deneme kesinliği bozduğu için reddedildi (en iyisi bile 8 yanlış tespit veriyordu). Sonunda sıra düzeyinde kanıt isteyen kurallarla benimsendi. Bu çalışma `master`'da da bulunan üç yanlış tespiti ortaya çıkardı; düzeltildi. Hiç görülmemiş 14000–14299'da dedektör 764 doğru / 0 yanlış tespit yapıyor (önceki `master` 663 / 2).

### Görselleştirme (4 Kasım)

- **Ne:** MetaDrive 3-D penceresi ve yanında "aracın bildikleri" görünümü: LiDAR haritası, aracın kendini sandığı yer ile gerçek yeri, bulduğu yuvalar, planı. Ayrıca gerçek zamanlı hız ayarı ve video kaydı.
- **Neden:** Aracın neden o kararı verdiğini görebilmek. Bu Mac'te pencere açılmıyordu (macOS 8x çoklu örneklemeyi reddediyor); 4x ile çözüldü.
- **Sonuç:** `--window`, `--video`, `--speed` seçenekleri ([metadrive.md](metadrive.md)).

### Sürüm kontrolü ve PR #2 (20 Aralık)

- **Sonuç:** Hiç görülmemiş 7900–7999'da 97/100, 0 yanlış, 0 çarpışma, konum hatası 17 / 32 cm. Geliştirme kümesi 119/120, paralel 55/59, MetaDrive 30/40 (boşluğu olan her otopark). [PR #2](https://github.com/zelihaguven/ihateparking/pull/2) birleştirildi.

## Bundan sonra

Aşağıdakiler bir **öneridir**: sıralama ve kapsam her aşamanın başında birlikte kararlaştırılır. Değişmeyen kural burada da geçerli: yeni bir özellik 0 yanlış park ve 0 çarpışmayı bozuyorsa eklenmez. Her aşama, hiç görülmemiş otoparklarda bir kez koşulan bir kabul ölçümüyle kapanır.

```mermaid
flowchart LR
    subgraph K["Kısa vade"]
        B1["B1 · Kalan paralel kayıplar"]
        B2["B2 · Sıra ucundaki yuvalar"]
        B3["B3 · Planlama süresi"]
    end
    subgraph O["Orta vade"]
        C["C · ROS2 katmanı"]
        D["D · Kamera ile çizgi algılama"]
        E["E · Hareketli engeller"]
        F["F · Zor koşullar"]
    end
    subgraph U["Uzun vade"]
        G["G · Gerçek sensör kayıtları"]
        H["H · Küçük ölçekli gerçek araç"]
    end

    B1 --> B2
    B3 --> C
    B3 --> E
    D --> F
    C --> G
    D --> G
    G --> H
    E --> H

    classDef short fill:#fff4d6,stroke:#b7791f,color:#4a3300
    classDef mid fill:#e3ecfb,stroke:#3b5b9a,color:#16264a
    classDef long fill:#efe3f7,stroke:#6b3fa0,color:#2e1446
    class B1,B2,B3 short
    class C,D,E,F mid
    class G,H long
```

Oklar "önce bu gerekli" demek. Okla bağlı olmayan işler (örneğin C ile D) aynı anda yürüyebilir.

### Kısa vade

**B1 · Kalan paralel kayıplar**
- **Neden:** Paralel kümede boş yuvası olan 59 otoparktan 4'ünde araç "boş yer bulunamadı" diyerek duruyor.
- **İlk adım:** Her kaybı sınıflandırmak: yuva hiç tespit edilmedi mi, tespit edildi ama rota bulunamadı mı, yoksa araç o bölgeyi hiç görmedi mi?
- **Tamam sayılır:** Düzeltmeler yeni otoparklarda 0 yanlış tespitle doğrulandı, paralel kümede ≥ 57/59.
- **Durum (26 Ara): tamam.** 57/59 (bir önceki koşuda 58), 0 yanlış park. Ayrıntı [progress.md](progress.md).

**B2 · Sıra ucundaki yuvalar**
- **Neden:** Araç yalnızca iki tarafında da kanıt olan yuvalara park ediyor. Sıranın ucundaki boş yuvaları bilinçli olarak almıyor. MetaDrive'da park edilemeyen 10 otoparkın hepsi bu yüzden.
- **İlk adım:** Duvar ucundaki paralel yuvalarda işe yarayan yöntemi denemek: yuvayı tek başına değil, sıranın tamamından gelen kanıtla kabul etmek.
- **Tamam sayılır:** MetaDrive'da sıra ucunda boş yuvası olan otoparkların çoğunda park, dedektörde 0 yanlış tespit. Kesinlik korunamıyorsa bu iş D'ye (çizgiler) kalır.
- **Durum (26 Ara): tamam.** MetaDrive 30/40 → 39/40, yeni kurallardan 0 yanlış tespit. Yalnızca dik sıralarda.

**B3 · Planlama süresi**
- **Neden:** Gerçek araç planı saniyede 5–10 kez yenilemeli. Bazı durumlarda planlama saniyeler sürüyor ve bu hiç ölçülmedi (PRD §7).
- **İlk adım:** Her görevde planlama süresini kaydetmek, en yavaş durumları bulmak.
- **Tamam sayılır:** Planlama süresinin %95'i bir hedefin altında (hedef ölçümden sonra birlikte belirlenecek).
- **Durum (26 Ara): tamam.** Hedef: kararların %95'i 5 s altında. Ölçülen: %95'i 25,5 s → 3,6 s, en uzunu 58,6 s → 7,6 s.

**Kapanış ölçümü (26 Ara):** hiç görülmemiş 16000–16099'da 99/100, 0 yanlış park, 0 çarpışma, konum hatası 17 / 37 cm.

### Orta vade

**C · ROS2 katmanı**
- **Neden:** Gerçek araç yazılımları birbirleriyle ROS2 üzerinden konuşur. Algoritma saf Python kalır; ROS2, `Plant` sınırına ince bir katman olarak eklenir.
- **İlk adım:** Algoritma ROS2 düğümü olarak çalışır, verisi yerleşik simülatörden ROS2 mesajlarıyla gelir: LaserScan, Odometry, Imu, Ackermann komutu.
- **Tamam sayılır:** Aynı otoparklar ROS2 ile ve ROS2'siz koşulduğunda birebir aynı sonucu veriyor. Ardından MetaDrive da ROS2 üzerinden bağlanıyor ve görev kayıt edilip (rosbag) yeniden oynatılabiliyor.
- **Karar gerekiyor:** ROS2 sürümü (öneri Jazzy), Docker, ilk hedef (öneri yerleşik simülatör).

**D · Kamera ile çizgi algılama**
- **Neden:** LiDAR boyalı yuva çizgilerini görmüyor. Bu yüzden konum hatası ~20 cm'nin altına inmiyor, paralel yuvada kaldırım boyunca konum belirsiz kalıyor, az araçlı otoparklarda yuva yerleştirilemiyor.
- **İlk adım:** Ayrı bir PRD. Ardından yerleşik simülatöre boyalı çizgileri gören sentetik bir kuşbakışı kamera eklemek ve çizgileri LiDAR haritasıyla birleştirmek.
- **Tamam sayılır:** Konum hatası medyanı 5 cm'nin altında, az araçlı otoparklarda da park, kabul kriterleri korunmuş.

**E · Hareketli engeller**
- **Neden:** Gerçek otoparkta yayalar, manevra yapan araçlar, alışveriş arabaları var. Görev şimdiye kadar yalnızca duran engellerle sınandı. İlk laboratuvarda (v1) bir dinamik güvenlik katmanı yazılmıştı ama göreve bağlı değil.
- **İlk adım:** Simülatöre yaya ve araç eklemek. Araç tehlikede durmalı, beklemeli, gerekirse yeniden planlamalı.
- **Tamam sayılır:** 0 temas, hareketli bir engele güvenli mesafeden fazla yaklaşma yok, park oranı yine ≥ %95.

**F · Zor koşullar**
- **Neden:** Simülatördeki sensör ve araç gerçekte olduğundan daha uysal.
- **İlk adım:** Sensör kalibrasyon hatası, LiDAR'da daha fazla kayıp, direksiyon ve gaz gecikmesi, kayan zemin. Kamera (D) geldikten sonra gece ve yağmur.
- **Tamam sayılır:** Her koşulda 0 yanlış park ve 0 çarpışma. Araç yapamayacağı durumda güvenle durup nedenini söylüyor.

### Uzun vade

**G · Gerçek sensör kayıtları**
- **Neden:** Simülasyonda iyi çalışan algı gerçek veride bozulabilir.
- **İlk adım:** Gerçek otoparklarda kaydedilmiş, açık LiDAR ve kamera veri setleriyle algıyı (harita, yuva tespiti, konum) çevrimdışı sınamak. C'deki kayıt ve yeniden oynatma bunun için gerekli.
- **Tamam sayılır:** Gerçek kayıtlarda yuva tespiti kesinliği %100.

**H · Küçük ölçekli gerçek araç**
- **Neden:** Algoritmanın gerçek bir araç üzerinde, gerçek gecikme ve gürültüyle çalıştığını göstermek.
- **İlk adım:** Donanım kararı: LiDAR'lı küçük ölçekli bir araç ve ROS2 üzerinden bağlanması. Gerçek boyutlu araç bu projenin kapsamı dışında. Gerçek araç ayrı bir güvenlik doğrulaması gerektirir.
- **Tamam sayılır:** Küçük ölçekli kurulu bir otoparkta tekrarlı denemelerde 0 temas ve doğru park.

Kısa vadenin ayrıntılı planı: `.claude/PRPs/plans/remaining-roadmap.plan.md`.

## Alınan kararlar

| Tarih | Karar | Neden |
|---|---|---|
| 20 Eki | Hedef: hiç görülmemiş otopark, yalnızca kendi sensörü | Gerçek sorun bu |
| 22 Eki | Araç sıkışınca beklemez, güvenle oradan çıkıp aramaya devam eder (F8) | Durup beklemek görevi bitirmiyordu |
| 25 Eki | Konum ve eksen hatası her park için değil, medyan ve %95 ile ölçülür; her park için zorunlu olan örtüşme ≥ %80 | Günlük parkta birkaç on santimlik kayıklık normal |
| 26 Eki | CARLA yok, MetaDrive var | CARLA bu Mac'te çalışmıyor; güvenilir ücretsiz GPU kiralama yolu yok |
| 29 Eki | Paralel yuvada konum hatası yalnızca yanal hatadır | Yuvanın kaldırım boyunca başlangıcı LiDAR'la belirlenemiyor |
| 1 Kas | Konum hatası hedefi 25 / 45 cm | Hata yuva merkezinin belirsizliğinden geliyor; altına inmek kamera gerektiriyor |
| 1 Kas | Duvar ucunda sürücü gibi park et, ama yalnızca sıra düzeyinde kanıtla | Kesinlik %100 kalmalı |

## Test kümeleri

Her küme yalnızca kendi işi için kullanılır. Kabul kümesi bir kez koşulur ve sonra "kullanılmış" sayılır.

| Küme | Otoparklar |
|---|---|
| Başlangıç ölçümü | 5000–5099 |
| Geliştirme (ayar burada yapılır) | 6000–6119 |
| Kabul (kullanılmış) | 7000–7999 |
| Dedektör geliştirme | 8000–8199, 9000–9299, 11000–14299 |
| Paralel senaryo | 9000–9059 |
| MetaDrive | 101–140 |
| Sıradaki kabul | 16000 ve sonrası |
