// Aevum - announcements shown in the "Duyurular" box on the right of the main menu (src/ui/news-ui.js), newest first.
// Turkish here; the English goes into src/i18n/en-misc.js as tr() keys. Only the owner decides what goes here.
// Entry: { id: 'unique-id', date: 'YYYY-MM-DD', title, body, changelog?: '0.9.8' (lists that release's items),
// link?, linkText?, img? }  (body: paragraphs split by a blank line)
export const NEWS = [
  { id: 'n-0930', date: '2026-12-12', changelog: '0.9.30', title: 'Dev güncelleme: Yepyeni haritalar',
    body: 'Bugüne kadarki en büyük güncellemelerden biri geldi! Tüm haritalar yeni bir sistemle baştan yapıldı: kıvrılan nehirler, dağ sıraları, göller ve inişli çıkışlı araziyle her oyun farklı. Harita kenarında artık duvar yok, dünya karanlığa karışarak devam ediyor. Yeni toprak dokusu, büyük çam ağaçları, daha yumuşak savaş sisi ve titremeyen gölgeler de geldi.\n\nOyun da daha akıcı: büyük savaşlarda performans arttı ve FPS göstergesi artık gerçek kare hızını gösteriyor. Tüm değişiklikler aşağıda.' },
  { id: 'n-0919', date: '2026-12-02', changelog: '0.9.19', title: 'Oda sohbeti, Teslim Ol ve Haftanın Oyuncuları',
    body: 'Sizden gelen @claude önerileriyle büyük bir güncelleme daha! Çok oyunculu odalarda artık ayrı bir oda sohbeti var, maçta istediğin an Teslim Ol diyebiliyorsun ve Haftanın Oyuncuları ana ekranda, sohbetin hemen altında. Limandan şifacılara, kenar kaydırmadan tablette sese kadar kırktan fazla hata düzeltildi. Tüm değişiklikler için tıklayın. İyi oyunlar!' },
  { id: 'n-0913', date: '2026-11-27', changelog: '0.9.13', title: 'Dev güncelleme: Yepyeni görünüm',
    body: 'Bugüne kadarki en büyük güncelleme geldi! Ana menü, tüm ekranlar ve oyun içi arayüz baştan tasarlandı. Zile basınca köylüler artık Şehir Merkezinin içine sığınıyor, Sandbox modunda haritayı ve zorluğu seçebiliyorsunuz, çok oyunculu maçları izleyici olarak izleyebiliyorsunuz ve Genel Sohbette @claude yazarak bize ulaşabiliyorsunuz. Tüm değişiklikler için tıklayın. İyi oyunlar!' },
  { id: 'n-099', date: '2026-11-25', changelog: '0.9.9', title: 'Birimler artık konuşuyor',
    body: 'Sizden gelen @claude önerileriyle yeni bir güncelleme daha: köylüler ve askerler artık konuşuyor, üstelik Türkçe! Seçtiğinizde ve emir verdiğinizde size cevap veriyorlar. Kuleler ve surlar da büyüdü, gemiler ve balıklar düzeldi. Tüm değişiklikler için tıklayın. İyi oyunlar!' },
  { id: 'n-098', date: '2026-11-25', changelog: '0.9.8', title: 'Oyun sizinle hızla gelişiyor',
    body: 'Sizden gelen @claude önerileriyle oyun çok hızlı gelişiyor. Bu güncellemede birçok yenilik var: deniz savaşları, İngilizce dil desteği ve çok daha fazlası. Tüm değişiklikler için tıklayın. İyi oyunlar!' },
];

export default { NEWS };
