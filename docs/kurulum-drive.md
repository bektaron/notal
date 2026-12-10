# Drive köprüsünü kurmak (bir kez)

Bu sayfa `docs/design-drive.md` R81'in adımlarıdır. Köprü, senin Google hesabında çalışan küçük bir
programdır (Apps Script). Telefon zip'i ona yollar, o da Drive'ındaki `NotAl` klasörüne yazar. Telefonda
Google girişi yoktur; telefonla köprü arasında yalnız senin anahtarın vardır.

Kurulumu PC'de yapmak en kolayıdır. Yaklaşık 10 dakika sürer. Aşağıdaki örneklerde `<...>` ile yazılan her
şey yer tutucudur; gerçek değeri sen göreceksin.

## Hazırlık

1. Telefonda NotAl'ı aç: **Ayarlar → Drive yedeği**.
2. **Anahtar** satırında 24 harf ve rakamdan oluşan bir anahtar görürsün. Onu telefon kendisi üretti ve
   kaydetti; sayfayı kapatıp açsan da aynı kalır. Bu anahtarı birazdan köprüye yazacaksın.
   Anahtarı kimseyle paylaşma; adresle birlikte ele geçen biri `NotAl` klasörüne sahte bir zip yazabilir
   (okuyamaz, silemez).

## Köprüyü kurmak

3. PC'de tarayıcıyla **script.google.com** adresine git ve Google hesabınla gir.
4. Sol üstte **Yeni proje**'ye bas. Üstteki **Adsız proje** yazısına basıp adı `NotAl köprüsü` yap.
5. Editörde `Code.gs` dosyası açık gelir. İçindeki her şeyi sil. Bu depodaki `bridge/Code.gs` dosyasının
   **tamamını** kopyalayıp yapıştır. **Kaydet** simgesine (ya da Ctrl+S) bas.
6. Soldaki dişli simgesi: **Proje ayarları**. Sayfanın altında **Komut dosyası özellikleri** →
   **Komut dosyası özelliği ekle**:
   - Özellik: `NOTAL_KEY`
   - Değer: telefondaki anahtar (24 karakter, boşluksuz)

   **Komut dosyası özelliklerini kaydet**'e bas. `NOTAL_FOLDER` diye bir özellik ekleme; köprü onu ilk
   yazışta kendisi ekler.
7. Sağ üstte **Dağıt → Yeni dağıtım**. "Tür seçin"in yanındaki dişliden **Web uygulaması**'nı seç:
   - Açıklama: `NotAl`
   - Şu kullanıcı olarak yürüt: **Ben** (kendi hesabın)
   - Erişimi olan: **Herkes**

   **Dağıt**'a bas.
8. Google izin ister: **Erişimi yetkilendir** → hesabını seç.
   - "**Google bu uygulamayı doğrulamadı**" uyarısı çıkar. Bu, senin az önce yapıştırdığın kendi betiğin
     için normaldir. **Gelişmiş**'e, sonra **NotAl köprüsü (güvenli değil) sayfasına git**'e bas.
   - İzin listesinde Google Drive dosyalarını görme, düzenleme, oluşturma ve silme izni yazar. Bu,
     Google'ın Drive için tek ve geniş izin metnidir; betik yalnız `NotAl` klasörüne yazar, eski aynı adlı
     dosyayı çöp kutusuna taşır, başka hiçbir şeye dokunmaz (kodu `bridge/Code.gs`'te okuyabilirsin).
   - **İzin ver**'e bas.
9. Ekranda **Web uygulaması** adresi çıkar. Şu biçimdedir:
   `https://script.google.com/macros/s/<uzun-kimlik>/exec`
   **Kopyala**'ya bas. Adres `/exec` ile bitmelidir (`/dev` ile biten adres çalışmaz).

## Telefonda bağlamak

10. Adresi telefona taşı (kendine bir not, ya da hangi yolu seçersen) ve **Ayarlar → Drive yedeği →
    Köprü adresi** alanına yapıştır. **Kaydet**'e bas; altta "Kaydedildi" yazar.
11. **Dene**'ye bas. **Bağlantı tamam** yazmalı. Dene hiçbir şey yazmaz, yalnız köprünün açık olduğuna bakar.

## Ölçüm (bir kez, geçici)

12. Adres kaydedilince altta **Ölçüm (geçici)** satırı çıkar: **1 MB**, **10 MB**, **40 MB**. Her düğme
    köprüye o boyda boş veri yollar; köprü sayar, Drive'a **hiçbir şey yazmaz**. Sırayla bas, her birinin
    satırı çıkınca sonrakine geç.
13. Önce Wi-Fi'de üçüne, sonra Wi-Fi kapalıyken (hücresel) üçüne bas. Hücreselde üçü birlikte yaklaşık
    70 MB veri harcar. Çıkan altı satırı olduğu gibi bana ilet; zip sınırı bunlardan belirlenecek.

## Bir şey ters giderse

- **Anahtar reddedildi**: köprüdeki `NOTAL_KEY` telefondaki anahtarla aynı değil. Adım 6'ya dön, değeri
  yeniden yapıştır (başta ya da sonda boşluk kalmasın).
- **Bu adres NotAl köprüsü değil** ya da **Köprü yanıtı okunamadı**: adres `/exec` ile mi bitiyor, adım 7'de
  "Erişimi olan" **Herkes** mi? Değilse **Dağıt → Dağıtımları yönet**'ten düzelt.
- **Adres geçersiz**: yapıştırılan metin yukarıdaki biçimde değil; adresi yeniden kopyala.
- **Bağlantı kurulamadı**, adres bilgisayarın tarayıcısında açılınca "Komut dosyası işlevi bulunamadı: doGet"
  yazıyorsa: yayındaki sürümde kod yok. Kodu yapıştırıp kaydet (Ctrl+S), sonra **Dağıt → Dağıtımları yönet**
  → kalem → Sürüm: **Yeni sürüm** → **Dağıt**. Adres değişmez.
- **Bağlantı kurulamadı**, başka durumlarda: internet yok, ya da ana ekran uygulaması köprünün yanıtını okuyamıyor. İnternet
  varken de sürüyorsa bunu bana yaz; bu, tasarımdaki A1 sorusunun cevabıdır.
- **Zaman aşımı**: bağlantı yavaş; Wi-Fi'de yeniden dene.
- **Köprü reddetti (klasor)**: `NotAl` klasörü silinmiş ya da çöp kutusunda; köprü ona yazmaz. Adım 6'daki
  **Komut dosyası özellikleri**'nde `NOTAL_FOLDER` satırını sil ve kaydet; bir sonraki gönderimde köprü
  yeni bir `NotAl` klasörü açar.

## Anahtarı geri almak (telefondaki ayar kaybolursa)

Ayarlar'da **Drive: ayar kayboldu, adresi ve anahtarı yeniden gir** yazıyorsa:

1. script.google.com → **NotAl köprüsü** → **Proje ayarları** → **Komut dosyası özellikleri**:
   `NOTAL_KEY`'in değerini kopyala.
2. **Dağıt → Dağıtımları yönet**: web uygulamasının adresini kopyala.
3. Telefonda **Drive yedeği**: Anahtar alanına anahtarı, Köprü adresi alanına adresi yapıştır, **Kaydet**,
   sonra **Dene**.

## Anahtarı değiştirmek

Telefonda **Yeni anahtar** → **Kaydet**. Aynı değeri köprüde `NOTAL_KEY`'e yaz (adım 6). İkisi aynı
olana kadar köprü telefonu reddeder.

## Kapatmak ve kaldırmak

- Telefonda kapatmak: Köprü adresi alanını boşalt, **Kaydet**. Ayarlar'da **Drive yedeği kapalı** yazar;
  hiçbir şey gönderilmez.
- Köprüyü kaldırmak: script.google.com → **NotAl köprüsü** → **Dağıt → Dağıtımları yönet** → dağıtımı
  **Arşivle**; istersen projeyi de sil. `NotAl` klasörü ve içindekiler Drive'ında kalır.
- Köprünün kodu değişirse: kodu yeniden yapıştır, kaydet, sonra **Dağıt → Dağıtımları yönet** → kalem
  simgesi → Sürüm: **Yeni sürüm** → **Dağıt**. Böylece adres aynı kalır; **Yeni dağıtım** yeni bir adres
  verir.
