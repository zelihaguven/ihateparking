# ihateparking — Ürün Gereksinimleri (PRD)

> Durum: **ONAYLANDI** (2026-10-20). Kabul kriterleri bağlayıcıdır.
> Mimari ve uzun vadeli yol haritası için: [real-system-architecture.md](real-system-architecture.md).

## 1. Problem

Sürücüye "şuraya park et" dendiğinde araç, daha önce hiç görmediği bir otoparkta boş yeri kendisi bulmalı ve oraya güvenle park etmelidir. Ezberlenmiş harita, önceden verilmiş yuva listesi ya da doluluk bilgisi kullanılmaz; araç yalnızca kendi sensörüne güvenir.

## 2. Hedef

Simülasyonda, rastgele üretilmiş ve hiç görülmemiş otoparklarda:

1. otoparkı kendi sensörüyle haritalamak,
2. gerçekten boş olan bir park yerini bulmak,
3. çarpmadan ve doğru yuvaya park etmek,
4. bulamıyorsa kontrollü biçimde durup bunu bildirmek.

## 3. Kapsam

**Bu sürümde var**
- 2-D simülasyon, rastgele otopark üreticisi (dik, açılı, paralel sıralar; değişken doluluk ve dönüş)
- Simüle LiDAR (gürültü ve ışın kaybı ile), doluluk haritası
- Haritadan park yeri tespiti, keşif, Hybrid A* planlama, takip kontrolü
- Görev sonu değerlendirmesi (yalnızca ölçüm için gerçek otopark verisi kullanılır)

**Bu sürümde yok** (sonraki sürümler)
- Kamera ve öğrenen algı modeli, 3-D simülatör, ROS2
- Hareketli engeller (yaya, araç), gece/yağmur, kalibrasyon hatası
- Gerçek araç entegrasyonu

## 4. Fonksiyonel gereksinimler

| No | Gereksinim |
|----|------------|
| F1 | Araç otoparka dair hiçbir ön bilgi almadan göreve başlar. |
| F2 | Harita yalnızca araç sensörünün ürettiği veriden oluşur. |
| F3 | Planlayıcı görülmemiş alanı park manevrasında engel sayar. |
| F4 | Her yeni taramada mevcut plan yeniden kontrol edilir; engel çıkarsa plan iptal edilir. |
| F5 | Boş yer bulunamazsa ya da süre dolarsa araç durur ve nedenini raporlar (`NO_SPACE_FOUND`, `TIMEOUT`, `GUARD_STOP`). |
| F6 | Her görev seed ile tekrar üretilebilir ve görsel olarak incelenebilir. |
| F7 | Dik (ileri/geri), açılı ve paralel park türlerinin hepsi desteklenir. |
| F8 | Araç sıkışırsa durup beklemez; çarpmadan oradan çıkmayı dener (kurtarma manevrası) ve aramaya devam eder. Kurtarma hamleleri de aynı çarpışma kontrolünden geçer. Yalnızca hiçbir güvenli hamle kalmadığında durur. |
| F9 | Araç kendi konumunu kusursuz bilmez; tekerlek/direksiyon odometrisi ve LiDAR'dan tahmin eder. Doğru park bu tahmin hatasına rağmen sağlanır. |

## 5. Kabul kriterleri

Ölçüm: geliştirmede hiç kullanılmamış en az 100 otoparklık bir seed kümesi (öneri: `5000:5100`).

| Metrik | Hedef | Kabul ölçümü (042dc32, seed 7000–7099, 100 otopark) |
|--------|-------|------------------------------------------------------|
| Doğru boş yuvaya park oranı | ≥ %95 | %99 (99/100) ✅ |
| Yanlış yere park | 0 | 0 ✅ |
| Çarpışma | 0 | 0 ✅ |
| Güvenli olmayan bitiş (hareket halinde kalma, kilitlenme) | 0 | 0 ✅ |
| Yuva örtüşmesi — **her park için** | ≥ %80 | en kötüsü %95.7 ✅ |
| Konum hatası — medyan (dik ve eğik: araç merkezi ile yuva merkezi; paralel: yalnızca yanal) | ≤ 25 cm | 19 cm ✅ |
| Konum hatası — parkların %95'i | ≤ 45 cm | 40 cm ✅ |
| Eksen hatası — medyan | ≤ 5° | 2.2° ✅ |
| Eksen hatası — parkların %95'i | ≤ 10° | 7.6° ✅ |
| Toplam görev süresi (simüle) — medyan | ≤ 90 sn | 37 sn ✅ |
| Park süresi (yuva bulunduktan sonra) — en kötü | ≤ 240 sn | ölçülecek (toplam görev en kötü 224 sn) |
| Yuva tespiti kesinliği (tespit edilenlerin gerçekten boş olması) | %100 | %100 (görev içinde yanlış park 0) ✅ |
| Konum tahmini açıkken doğru park oranı | ≥ %95 | %97 (97/100; dc49f04, seed 7900–7999, odometri + jiroskop + LiDAR eşleme; yanlış park 0, çarpışma 0, konum hatası 17 / 32 cm, en kötü örtüşme %82) ✅ |
| Otomatik test paketi | tamamı geçer | 80 geçti, 3 atlandı (CasADi yok) ✅ |

Konum ve eksen hatası her park için tek tek sınır değildir: günlük kullanımda birkaç on santimlik kayıklık normaldir. Her park için zorunlu olan, aracın yuvanın içinde (örtüşme) ve çarpışmasız durmasıdır. Medyan tipik parkı, %95'lik değer seyrek kötü parkları sınırlar (2026-10-25'te onaylandı).

Kabul ölçümünde araç hiç paralel yuvaya park etmedi (63 dik, 36 eğik); paralel park ayrı bir test kümesiyle (`--scenario parallel`) doğrulanıyor.

Konum hatası hedefi 2026-11-01'de medyan 20 → 25 cm, %95 40 → 45 cm olarak güncellendi. Ölçümler hatanın konum tahmininden (aynı yuvalarda ortalama +0.7 cm) ya da manevradan (araç hedefine medyan 3.6 cm) değil, yuva merkezinin tahmininden geldiğini gösterdi: çizgiler LiDAR'da görünmüyor ve park halindeki komşular yuvalarında ±45 cm kayık durabiliyor, bu yüzden merkez ancak ~20 cm hassasiyetle bulunabiliyor. Daha sıkı bir hedef, yuva çizgilerini gören (kamera) bir algılama gerektirir; bu yol haritasında ayrı bir adımdır. Her park için örtüşme şartı (≥ %80) değişmedi.

Paralel yuvalar ve süre için iki ek kural (2026-10-29'da onaylandı):

- **Paralel yuvada konum hatası yalnızca yanal ölçülür** (bordüre dik yönde). 6.2–7.0 m'lik bir yuvadaki 4.4 m'lik araç boyuna yönde ±1 m kayabilir ve yine yuvanın içindedir; çizgiler görünmediği için yuvanın boyuna merkezi ancak park halindeki komşulardan, onlar da yuvalarında ±1 m kaymışken, tahmin edilebilir. Her park için örtüşme şartı (≥ %80) paralel yuvalarda da aynen geçerlidir.
- **240 sn sınırı park süresine uygulanır**: yuvanın bulunduğu (ya da paralel yuva için yanına çekilmeye karar verildiği) andan park bitene kadar. Toplam görev süresi otoparkı keşfetmeyi de içerir; yalnızca tek tür boş yuvanın olduğu bir otoparkta bütün lotu dolaşmak gerekebilir. Toplam süre için medyan ≤ 90 sn hedefi ve 420 sn'lik görev zaman aşımı geçerliliğini korur.

Bir sürüm ancak tüm kriterler aynı ölçüm kümesinde sağlanırsa "tamamlandı" sayılır.

## 6. Yol haritası

Ne yapıldığı, neden yapıldığı ve sonuçları: [roadmap.md](roadmap.md).

Her aşamada en üst öncelik doğru parktır: 0 yanlış park, 0 çarpışma, ≥ %95 başarı. Yeni bir özellik bu kriterleri bozuyorsa eklenmez.

1. **Başarı oranı:** Mevcut simülasyonda %68'den ≥ %95'e çıkmak.
2. **Konum tahmini:** Araca kusursuz konum vermeyi bırakmak. Gürültülü odometri ile LiDAR eşlemesinden konum tahmin edip yine ≥ %95 doğru park etmek.
3. **Daha gerçekçi simülatörde doğrulama:** Aynı görevi 3-D, gerçekçi sensörlü bir simülatörde çalıştırmak. CARLA kullanılmayacak (2026-10-26 kararı): bu Mac'te (Apple M4 Pro) çalışmaz, ücretsiz ve güvenilir bir GPU kiralama yolu da yok. Yerine Mac'te ücretsiz çalışan bir simülatör (aday: MetaDrive) denenecek.
4. **ROS2 katmanı:** Algoritma saf Python kütüphanesi olarak kalır; üstüne `stack_contracts.py` sözleşmelerini ROS2 mesajlarına çeviren ince bir katman eklenir (Docker ya da Linux üzerinde).

## 7. Bilinen açıklar

- Başarısızlıkların çoğu `NO_SPACE_FOUND`. Gerçek otoparkta boş yer var, ama araç onu ya görmüyor ya da kabul etmiyor. Detektör şimdilik yalnızca iki yanı dolu yuvaları kabul ediyor; tek komşulu yuvalara izin vermek kesinliği %55'e düşürdü.
- Kurtarma davranışı (F8), mimari belgedeki "sahne bilinmiyorsa yalnızca dur" ilkesinin yerine geçer. Bu bilinçli bir ürün kararıdır.
- Planlama süresi bazı durumlarda saniyeler sürüyor; mimari belgedeki 5–10 Hz yeniden planlama hedefi ölçülmedi.
