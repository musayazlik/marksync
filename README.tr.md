<img src="docs/logo.png" alt="" width="72" height="72">

# Markunify

[![CI](https://github.com/musayazlik/markunify/actions/workflows/ci.yml/badge.svg)](https://github.com/musayazlik/markunify/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/musayazlik/markunify)](https://github.com/musayazlik/markunify/releases)

**Chrome, Brave, Edge ve Firefox** arasında yer imlerini eşitleyen, yedekleri
**kendi Google Drive'ınızda** tutan açık kaynak eklenti.

Brave'de bir yer imi ekleyin, Firefox'u açın: aynı klasörde, aynı sırada
oradadır. Üçüncü taraf bir sunucu yoktur; her şey Google Drive'ınızdaki
`Markunify` klasöründe durur ve eklenti Drive'daki başka hiçbir dosyayı göremez.

![Bulut depolama üzerinden birbirine bağlanan iki tarayıcı penceresinde aynı yer imi](docs/images/markunify-cover.jpg)

## Ekran görüntüleri

### Etikete göre yer imi arama

Markunify'ı tarayıcının araç çubuğundan açın ve bu etikete sahip yer imlerini bulmak için `#css` yazın.

<img src="docs/images/bookmark-search-tr.png" alt="Markunify açılır penceresinde css etiketli dört yer imi, klasör yolları ve etiketleriyle görünüyor" width="340">

### Değişiklikleri inceleme ve yer imi geri getirme

**Ayarlar** bölümünde, karşılaştırmak istediğiniz yedeğin yanındaki **Geçmiş** düğmesine tıklayın. Geri getirmek istediğiniz yer imlerini işaretleyin ve **Geri getir** düğmesini kullanın.

![Sürüm geçmişinde dört değişiklik listeleniyor ve kaldırılan bir yer imi geri getirmek üzere seçili](docs/images/version-history-tr.png)

## Özellikler

- Chromium tarayıcılar ve Firefox arasında çift yönlü eşitleme, istediğiniz kadar bilgisayarda
- Yer imleri çubuğu, Diğer yer imleri, Mobil ve Firefox'un Yer İmleri Menüsü tarayıcılar arasında eşleşir
- Alan bazında çakışma çözümü: bir tarayıcıda yeniden adlandırma, diğerinde taşıma; ikisi de korunur
- Aynı yer imleri zaten olan bir tarayıcı bağlandığında kopya oluşmaz
- Bir eşitleme yer imlerinin çoğunu silecekse durur ve onay ister
- Google Drive'a otomatik ve elle yedekleme, tek tıkla geri yükleme
- Ailenizle ya da ekibinizle paylaşılan klasörler: tek bir klasör, kendi Drive dosyası üzerinden diğer Google hesaplarıyla eşitlenir; düzenleyiciler ve görüntüleyiciler Drive izinlerine göre çalışır
- Google Drive yerine kendi sunucunuz: herhangi bir WebDAV sunucusu (Nextcloud, ownCloud, NAS) aynı şifreleme ve çakışmaya karşı güvenli yazmayla aynı dosyaları tutar
- Yer imleriniz her telefonda: Drive'ınızı doğrudan okuyan salt okunur bir web uygulaması (ana ekrana eklenebilir, iOS Safari ve Android'de çalışır); arama, etiketler ve şifreleme desteğiyle ([viewer/](viewer/))
- Yapay zekâ asistanları: `markunify-mcp` sunucusuyla Claude, Codex, Cursor ve diğer MCP istemcileri yer imlerinizde arama yapar, bir gelen kutusu klasörünü düzenler ve yer imlerine açıklayıcı başlıklar verir; OpenRouter anahtarı yerine kendi Claude veya ChatGPT planınızla. Her değişikliği Markunify'ta siz onaylarsınız ([mcp/](mcp/))
- Anlamla arama: hiçbir kelime eşleşmese bile yer imlerini konusuna göre bulun (isteğe bağlı; OpenRouter'da ya da kendi sunucunuzda embedding, indeks Drive üzerinden paylaşılır)
- Yeniden keşfet: günde ya da haftada bir, popup unuttuğunuz birkaç yer imini (bazıları son kaydettiklerinizle ilgili) açmanız, tutmanız, arşivlemeniz ya da silmeniz için getirir; varsayılan kapalı, hiçbir şey tarayıcıdan çıkmaz
- Tarayıcılar arasında eşitlenen etiketler: yapay zekâ önerir, popup'ta düzenlersiniz, popup aramasında `#etiket` ile süzersiniz
- Sürüm geçmişi: herhangi bir yedeği şimdiki yer imlerinizle karşılaştırın (kaldırılan, taşınan, adı değişen, eklenen; klasöre göre), tek bir yer imini ya da klasörü geri getirin, bir yer imini hâlâ içeren yedeği bulun
- Başka tarayıcıdan içe aktarma (Markunify kurulu tarayıcıdan ya da herhangi bir tarayıcının HTML dosyasından), kopyasız birleştirme veya yeni klasöre koyma
- Standart HTML yer imi dosyasına dışa aktarma
- Türkçe, İngilizce ve Almanca arayüz (tarayıcının dilini izler ya da Ayarlar'dan seçilir); eşitleme müdahale gerektirdiğinde araç çubuğu simgesinde uyarı rozeti
- Yinelenen yer imi bulucu: birden fazla kez kaydedilmiş sayfalar (fark yalnızca http/https, sondaki eğik çizgi ya da `utm_` parametreleri olsa bile); her birinden bir kopya tutulur, önce yedek alınır
- Bağlantı denetimi: sayfası kaybolmuş ya da taşınmış yer imlerini bulur; taşınanı yeni adresiyle güncelleyin, kaybolanı [Wayback Machine](https://web.archive.org)'deki kayıtlı kopyasına yönlendirin
- Kendi [OpenRouter](https://openrouter.ai) anahtarınızla isteğe bağlı yapay zekâ düzenlemesi: bir gelen kutusu klasörü seçin, model (varsayılan Claude Opus) oraya eklediğiniz her yer imini araştırır, en uygun klasöre taşır ve sitenin ne olduğunu, ne için kullanıldığını açıklar; her karar Geri al seçeneğiyle bir kayıt sayfasında listelenir
- Doğrudan Anthropic'ten Claude: "Claude (Anthropic API anahtarı)" seçeneğini seçin ve OpenRouter yerine kendi Anthropic API anahtarınızı, Claude'un kendi web araştırmasıyla kullanın (kullandıkça ödenir; Claude Pro veya Max planı aşağıdaki MCP sunucusuyla çalışır, çünkü Anthropic uygulamaların bu planlarla giriş yapmasına izin vermiyor)
- OpenRouter olmadan ücretsiz ve gizli yapay zekâ düzenlemesi: kendi OpenAI uyumlu sunucunuzu (Ollama, LM Studio, vLLM, llama.cpp) ya da tarayıcının cihaz üzerindeki yerleşik modelini (Chrome 138+, Gemini Nano) kullanın
- Yer imlerini yapay zekâyla adlandırma: klasörleri seçin, yapay zekâ her sayfayı okuyup sitenin ne işe yaradığını anlatan anlaşılır bir başlık önersin; kaydetmeden önce her öneriyi düzenleyin, her değişikliği geri alın
- Tüm kütüphaneyi yapay zekâyla toparlama: aynı anlama gelen klasörleri birleştirme, belirsiz olanları yeniden adlandırma, anlaşılmayan başlıkları temizleme ve boş klasörleri kaldırma; önce maliyet tahmini, incelenebilir bir plan, yedek ve her değişiklik için Geri al
- Yapay zekâ ekleri: OpenRouter'ın tüm model listesinden arayarak seçim (ücretsiz / web araştırması filtreleri, fiyatlar), mevcut bir klasörü önizleme ve onayla toplu düzenleme, aylık harcama sınırı ve popup'ta OpenRouter bakiyesi ile harcamalar
- Popup'tan tüm yer imlerinde anlık arama (başlık, adres, klasör ve yapay zekânın site hakkında öğrendikleri; aksan duyarsız)
- İsteğe bağlı uçtan uca şifreleme: Drive'daki eşitleme dosyası, yedekler ve tarayıcı listeleri yalnızca sizin bildiğiniz bir parolayla şifrelenir (AES-256-GCM, PBKDF2)
- Hesap adresi ekranda gizli görünür (`ja*****2@example.com`), tıklayınca açılır

## Kararlılık

Markunify 1.0 kararlı bir sürümdür. 1.0'dan itibaren sürümler [anlamsal sürümlemeyi](https://semver.org/lang/tr/)
izler: sizin bir şey yapmanızı gerektiren bir değişiklik (örneğin eski sürümlerin okuyamadığı yeni bir
eşitleme dosyası biçimi) yalnızca yeni bir ana sürümle gelir ve sürüm notlarında belirtilir. Eşitlediğiniz
her tarayıcıda Markunify'ı güncel tutun.

## Desteklenen tarayıcılar

| Tarayıcı | Nereden kurulur | Not |
|---|---|---|
| Chrome, Brave, Vivaldi, Arc, Yandex ve diğer Chromium tarayıcılar | Chrome Web Store | Google hesabıyla giriş yapılmış Chrome'da hem hesaptaki hem "sadece bu cihazda" duran yer imleri senkronlanır |
| Microsoft Edge | Edge Eklentileri veya Chrome Web Store | |
| Opera | Opera Eklentileri veya Chrome Web Store | "Sıralanmamış yer imleri" Diğer yer imleri olarak senkronlanır; Çöp kutusu ve Hızlı Arama senkronlanmaz |
| Firefox, LibreWolf, Waterfox, Zen, Floorp (masaüstü) | Firefox Eklentileri | Yer İmleri Menüsü, Chromium tarayıcılarda "Bookmarks Menu" klasörü olarak görünür |
| Safari | mümkün değil | Safari eklentilerinde yer imi API'si yok. Safari'den HTML dışa aktarıp başka tarayıcıda içe aktarın |
| Mobil tarayıcılar | mümkün değil | Android ve iOS'ta eklentiler için yer imi API'si yok |

## Yapay zekâ asistanları (MCP)

`markunify-mcp` sunucusu Claude Desktop, Claude Code, Codex, Cursor gibi MCP istemcilerinin yer
imlerinizde arama yapmasını, onları klasörlere yerleştirmesini ve açıklayıcı başlıklar vermesini sağlar.
Böylece yapay zekâ işi, eklentideki OpenRouter anahtarlı düzenleme yerine kendi asistan uygulamanızda,
Claude veya ChatGPT planınızla yapılır. Sunucu bilgisayarınızda çalışır ve yer imlerini doğrudan Drive'daki
Markunify klasöründen okur; açık bir tarayıcıya gerek yoktur. Node.js 20 veya üstü gerekir.

1. **Bir kez giriş yapın**, Markunify eklentisinde kullandığınız Google hesabıyla:

   ```sh
   npx markunify-mcp login
   ```

   Tarayıcıda Google'ın izin sayfası açılır. Yalnızca `drive.file` izni istenir: Markunify'ın
   oluşturduğu dosyalar dışında Drive'ınızdaki hiçbir şeyi göremez. Giriş bilgisi yalnızca sizin
   okuyabildiğiniz bir dosyada saklanır (Windows'ta `%APPDATA%\markunify-mcp`, macOS ve Linux'ta
   `~/.config/markunify-mcp`). `npx markunify-mcp logout` bu dosyayı siler.

2. **MCP istemcinize ekleyin.**

   Claude Code:

   ```sh
   claude mcp add markunify -- npx -y markunify-mcp
   ```

   Claude Desktop (`claude_desktop_config.json`) veya Cursor (`~/.cursor/mcp.json`):

   ```json
   {
     "mcpServers": {
       "markunify": {
         "command": "npx",
         "args": ["-y", "markunify-mcp"]
       }
     }
   }
   ```

   Uçtan uca şifreleme açıksa parolanızı da verin: Claude Code'da
   `claude mcp add markunify -e MARKUNIFY_PASSPHRASE=… -- npx -y markunify-mcp`, JSON'da
   `"env": { "MARKUNIFY_PASSPHRASE": "…" }`.

Asistan şu araçları kullanır: `search_bookmarks` (başlık, adres, klasör veya etiketle arama; `#etiket`
etikete göre süzer), `list_folders`, `list_folder`, `get_bookmark`, `sorting_context`, `naming_context`,
`read_page` ve `propose_changes`.

**Planınızla düzenleme ve adlandırma.** Claude Desktop'ta **+** menüsü → **markunify** altından
**Sort bookmarks into folders** (klasörlere yerleştir) veya **Give bookmarks clear titles** (açıklayıcı
başlık ver) seçin. Claude Code'da `/mcp__markunify__sort_bookmarks "Gelen Kutusu"` yazın. Codex veya başka
bir istemcide doğrudan isteyin: *"Markunify ile Gelen Kutusu klasörümü düzenle."* Asistan emin olmadığı
sayfaları okur ve eklentideki yapay zekâ düzenleme ve adlandırma kurallarıyla taşıma (etiketleriyle) veya
yeni başlık önerir. Ayrıntılar: [mcp/README.md](mcp/README.md#sort-and-name-with-your-assistant).

**Yer imlerinize kendisi dokunmaz.** Önerdiği değişiklikler (taşıma, başlık değiştirme, klasörü yeniden
adlandırma, klasörleri birleştirme, taşıdığı veya adlandırdığı yer imi için etiketler) Drive'da bekler. Markunify'ın Ayarlar sayfasını bir sonraki
açışınızda *Kütüphaneyi toparla* incelemesinde görünür; istediklerinizi işaretleyip uygularsınız ve her
birini geri alabilirsiniz.

Yer imleriniz Drive'dan bilgisayarınızdaki bu sunucuya, oradan da bağladığınız asistana gider;
başka hiçbir yere gitmez. Kendi derlediğiniz bir eklentiyle (fork) kullanım için:
[mcp/README.md](mcp/README.md).

## Gizlilik

- İstenen Google izinleri: `drive.file` (yalnızca Markunify'ın oluşturduğu dosyalar), `openid`, `email`.
- Yer imleri tarayıcıdan doğrudan Google Drive'a gider; Markunify'ın sunucusu yoktur.
- Erişim token'ı oturum deposunda tutulur ve tarayıcı kapanınca silinir.
- *Disconnect* yalnızca tıkladığınız tarayıcının bağlantısını keser; diğer tarayıcılarınız bağlı kalır.
  Markunify'ın erişimini her yerden kaldırmak için https://myaccount.google.com/permissions adresini kullanın.
- Yapay zekâ düzenlemesi varsayılan olarak kapalıdır. Yalnızca bir tarayıcıda açtığınızda (bu sırada
  `openrouter.ai`, `api.anthropic.com` ya da kendi sunucunuzun adresi için izin istenir), o tarayıcı gelen kutusuna
  eklediğiniz her yer iminin başlığını ve adresini (sorgu kısmı olmadan) ve klasör adlarınızı o
  sağlayıcıya ve seçtiğiniz modele gönderir. Tarayıcının yerleşik modeliyle hiçbir şey cihazdan
  çıkmaz. API anahtarları o tarayıcının yerel deposunda kalır, Drive'a hiçbir zaman yüklenmez.
- Bağlantı denetimi yalnızca siz başlattığınızda çalışır (bu sırada tüm siteleri açma izni istenir).
  Her yer iminin adresini çerezleriniz olmadan ister, kendi bilgisayarınızdaki veya yerel ağınızdaki
  adresleri hiç açmaz ve kaybolan her sayfanın adresini `archive.org`'da arar.
- Şifreleme açıkken Drive'da yalnızca şifreli dosya içerikleri bulunur. Dosya adları, tarihler, tarayıcı
  adları ve yer imi sayıları (yedek ve içe aktarma listelerinde görünenler) okunabilir kalır. Parola
  tarayıcılarınızdan çıkmaz; her tarayıcı türetilen anahtarı bağlantıyı kesene kadar yerel deposunda tutar.
  Unutulan parola kurtarılamaz: *Parolamı unuttum* şifreli dosyaları siler ve eşitlemeyi yer imlerinizden
  yeniden başlatır; yer imlerinize dokunulmaz.

## Geliştirme

```sh
pnpm install
cp .env.example .env      # Google OAuth client ID'nizi ekleyin (docs/GOOGLE_SETUP.md)
pnpm dev                  # Chrome
pnpm dev:firefox          # Firefox
pnpm test
pnpm build:all            # chrome, firefox, edge, opera
pnpm zip:all              # mağaza paketleri
```

Ayrıntılar için [README.md](README.md) ve [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Ücretsiz ve ücretsiz kalacak

Markunify'ın kendine ait bir sunucusu ya da hesabı yok ve böyle kalacak:

- Her şey ücretsiz. Yapay zekâ özellikleri kendi anahtarınızla (OpenRouter), kendi sunucunuzda
  (Ollama, LM Studio, ...) ya da tarayıcının yerleşik modeliyle çalışır; Markunify isteklerinizin
  ücretini ödemez ve onları hiç görmez.
- Ücretli paket, "Pro" özellik ya da barındırılan bir yapay zekâ aracısı yok: bunlar bir sunucu
  gerektirir ve verilerinizin yalnızca tarayıcılarınız, Drive'ınız ve seçtiğiniz yapay zekâ
  sağlayıcısı arasında dolaştığı sözünü bozar.
- Markunify işinize yarıyorsa en çok bir yıldız, bir hata bildirimi, bir çeviri ya da bir pull
  request yardımcı olur.

## Sürümler

Sürümler otomatik çıkar ([CONTRIBUTING.md](CONTRIBUTING.md#releases)). Her sürümün
değişiklikleri [CHANGELOG.md](CHANGELOG.md) dosyasında, mağaza paketleri ise
[GitHub Releases](https://github.com/musayazlik/markunify/releases) sayfasındadır.
