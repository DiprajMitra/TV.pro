package tv.pro.player.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import tv.pro.player.model.Channel

/**
 * The catalogue's performance.
 *
 * The channel list is sorted on the main thread, and the sort asks every
 * channel which competition it carries — a lookup that matches the channel's
 * name against every alias and every club in the registry.
 *
 * That lookup used to compile a regular expression for every comparison, so
 * a single sort of the sports catalogue cost roughly seventy thousand regex
 * compilations. On a mid-range phone that is several seconds of blocked main
 * thread, and the app never finished drawing its first frame: it sat on the
 * loading screen.
 *
 * These tests put a budget on the sort so the regression cannot come back
 * silently. The budget is deliberately loose — it is there to catch a return
 * to per-call compilation, not to measure the hardware.
 */
class CataloguePerformanceTest {

    /**
     * The real sports catalogue's channel names and groups.
     *
     * Taken from iptv-org's sports category file, so the measurement is of
     * the names the app actually sorts rather than of synthetic ones.
     */
    private val catalogue: List<Pair<String, String>> = listOf(
        "5Gold (1080p)" to "Sports",
        "5Live (1080p)" to "Sports",
        "5Max (1080p)" to "Sports",
        "5Plus (1080p)" to "Sports",
        "5Sport 4K (1080p)" to "Sports",
        "5Sport" to "Sports",
        "5Stars (1080p)" to "Sports",
        "30A Golf Kingdom (720p)" to "Sports",
        "A Spor SD (1080p)" to "Sports",
        "ACC Digital Network (1080p)" to "Sports",
        "ACI Sport TV SD (1080p)" to "Sports",
        "ACL Cornhole TV (1080p)" to "Sports",
        "ADO TV (720p)" to "Kids;Sports",
        "Africa 24 Sport (1080p)" to "News;Sports",
        "Al Iraqia Sport (720p)" to "Sports",
        "Alfa Sport (1080p) [Not 24/7]" to "Sports",
        "American Ninja Warrior (1080p)" to "Sports",
        "AntenaPlay Events (576p) [Not 24/7]" to "Sports",
        "AntenaSport" to "Sports",
        "Arena4" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.3\" group-title=\"Sports\",Arena Sport 1" to "Sports",
        "Arena Sport 1 Premium" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.3\" group-title=\"Sports\",Arena Sport 2" to "Sports",
        "Arena Sport Premium M1" to "Sports",
        "Arena Sport Premium M2" to "Sports",
        "Arena Sport Premium M3" to "Sports",
        "Arryadia (720p)" to "Sports",
        "AS3 Sport TV (1080p)" to "Sports",
        "Astrahan.Ru Sport (720p)" to "Sports",
        "ATG Live (720p)" to "Sports",
        "Awapa Sports TV (1080p) [Not 24/7]" to "Sports",
        "AyM Sports (1080p)" to "Sports",
        "Azteca Deportes Network (720p)" to "Sports",
        "Bahrain Sports 1 (720p) [Not 24/7]" to "Sports",
        "Bahrain Sports 2 (720p) [Not 24/7]" to "Sports",
        "Band Sports (1080p)" to "Sports",
        "beIN Sports 1 (720p)" to "Sports",
        "beIN Sports 1 France (1080p)" to "Sports",
        "beIN Sports 2 (720p)" to "Sports",
        "beIN Sports 3 (720p)" to "Sports",
        "beIN Sports 4 (1080p)" to "Sports",
        "beIN Sports 5 (1080p)" to "Sports",
        "beIN Sports 6 (1080p)" to "Sports",
        "beIN Sports 7 (1080p)" to "Sports",
        "beIN Sports 8 (1080p)" to "Sports",
        "beIN Sports (720p)" to "Sports",
        "beIN Sports English 1 (1080p)" to "Sports",
        "beIN Sports News (1080p)" to "Sports",
        "beIN Sports Xtra 1 (1080p)" to "Sports",
        "beIN Sports Xtra 2 (1080p)" to "Sports",
        "beIN SPORTS XTRA (1080p)" to "Sports",
        "beIN SPORTS XTRA en Espanol (1080p)" to "Sports",
        "BEK Sports West (720p)" to "Sports",
        "Belarus-5 (1080p) [Not 24/7]" to "Sports",
        "Belarus-5 HD (1080p)" to "Sports",
        "Belarus-5 Internet (1080p) [Not 24/7]" to "Sports",
        "Bellator MMA" to "Sports",
        "Bicolor+ (720p)" to "Sports",
        "Bicolor+ Premium 2 (720p)" to "Sports",
        "Bicolor+ Premium 3 (720p)" to "Sports",
        "Bicolor+ Premium [Geo-blocked]" to "Sports",
        "Billiard TV (1080p) [Geo-blocked]" to "Sports",
        "Boks TV (720p)" to "Sports",
        "Brondby TV" to "Sports",
        "Canal do Inter (720p) [Not 24/7]" to "Sports",
        "Canal Showsport (720p)" to "Sports",
        "Canal+ Golf" to "Sports",
        "Canal+ Sport 2 SK" to "Sports",
        "Canal+ Sport 3 SK" to "Sports",
        "Canal+ Sport 4 SK" to "Sports",
        "Canal+ Sport 5 SK" to "Sports",
        "Canal+ Sport 6 SK" to "Sports",
        "Canal+ Sport 7 SK" to "Sports",
        "Canal+ Sport 8 SK" to "Sports",
        "Canal+ Sport SK" to "Sports",
        "CBC Sport [Geo-blocked]" to "Sports",
        "CBS Sports Golazo Network (720p)" to "Sports",
        "CBS Sports HQ (720p)" to "Sports",
        "CCTV-5+ (1080p)" to "Sports",
        "CCTV-16 HD (1080p)" to "Sports",
        "CCTV-Billiards (1080p)" to "Sports",
        "CCTV-Golf & Tennis (1080p)" to "Sports",
        "CCTV-Storm Football (1080p)" to "Sports",
        "CDN Deportes (720p) [Not 24/7]" to "Sports",
        "Claro Sports (1080p)" to "Sports",
        "Colimdo TV (1080p)" to "Sports",
        "Combate (720p)" to "Sports",
        "Cricket Gold (1080p)" to "Sports",
        "CRTV (Chile) (720p)" to "Sports",
        "CRTV Sports and Entertainment SD (360p)" to "Sports",
        "CT Sport (720p)" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",DAZN 1 Germany" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",DAZN 1 Portugal" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",DAZN 2 Germany" to "Sports",
        "DAZN Combat (684p)" to "Sports",
        "DAZN Darts x Pluto TV" to "Sports",
        "DAZN F1 (1080p)" to "Sports",
        "DAZN Heldinnen x Pluto TV" to "Sports",
        "DD Sports (1080p)" to "Sports",
        "DD Sports HD (1080p)" to "Sports",
        "DeporTV (1080p)" to "Sports",
        "Diema Sport (1080p)" to "Sports",
        "Digi Sport 1 HD (1080p)" to "Sports",
        "Digi Sport 2 (1080i)" to "Sports",
        "Digi Sport 3 HD (1080i)" to "Sports",
        "Digi Sport 4 (1080i)" to "Sports",
        "Dong Nai TV 2 (1080p)" to "Entertainment;Sports",
        "DraftKings Network (1080p)" to "Sports",
        "DSports 2" to "Sports",
        "DSports (1080p)" to "Sports",
        "DSports Uruguay Premium (1080p)" to "Sports",
        "DT Play (720p)" to "Sports",
        "El Canal del Futbol (576p)" to "Sports",
        "El-Heddaf TV (1080p)" to "Sports",
        "Eleven Sports 1" to "Sports",
        "Eleven Sports 2 (1080p)" to "Sports",
        "Eleven Sports 3 (1080p)" to "Sports",
        "Eleven Sports 4 (1080p)" to "Sports",
        "Entel Gol+ (1080p)" to "Sports",
        "Equidia (1080p)" to "Sports",
        "ESPN 2 HD (720p)" to "Sports",
        "like Gecko) Chrome/154.0.0.0 Safari/537.36 VLC/3.0.18 LibVLC/3.0.18\" group-title=\"Sports\",ESPN 2 Latin America Argentina" to "Sports",
        "ESPN 2 Latin America Colombia (1080p)" to "Sports",
        "ESPN 3 (1080p)" to "Sports",
        "like Gecko) Chrome/154.0.0.0 Safari/537.36\" group-title=\"Sports\",ESPN 3 Latin America (1080p)" to "Sports",
        "like Gecko) Chrome/154.0.0.0 Safari/537.36 VLC/3.0.18 LibVLC/3.0.18\" group-title=\"Sports\",ESPN 3 Latin America Argentina" to "Sports",
        "ESPN 4 (1080p)" to "Sports",
        "like Gecko) Chrome/154.0.0.0 Safari/537.36\" group-title=\"Sports\",ESPN 4 Latin America (1080p)" to "Sports",
        "ESPN 5 Latin America (1080p)" to "Sports",
        "like Gecko) Chrome/154.0.0.0 Safari/537.36\" group-title=\"Sports\",ESPN 6 Latin America (1080p)" to "Sports",
        "ESPN 7 Latin America (1080p)" to "Sports",
        "ESPN8: The Ocho (1080p)" to "Sports",
        "ESPN (Brazil) (1080p)" to "Sports",
        "ESPN (United States) (432p)" to "Sports",
        "ESPN (United States) HD (720p)" to "Sports",
        "ESPN Deportes HD (720p)" to "Sports",
        "like Gecko) Chrome/154.0.0.0 Safari/537.36\" group-title=\"Sports\",ESPN Latin America (1080p)" to "Sports",
        "like Gecko) Chrome/154.0.0.0 Safari/537.36 VLC/3.0.18 LibVLC/3.0.18\" group-title=\"Sports\",ESPN Latin America Argentina" to "Sports",
        "ESPN Latin America Colombia (1080p)" to "Sports",
        "like Gecko) Chrome/145.0.0.0 Safari/537.36\" group-title=\"Sports\",ESPN Latin America Mexico" to "Sports",
        "ESPN Premium" to "Sports",
        "ESPN Premium HD (1080p)" to "Sports",
        "ESPNU HD (720p)" to "Sports",
        "Esport3 (1080p) [Geo-blocked]" to "Public;Sports",
        "Esport3 Originals (1080p) [Not 24/7]" to "Public;Sports",
        "European Racing Channel" to "Sports",
        "Eurosport 1 (1080p)" to "Sports",
        "Eurosport 1 Bulgaria" to "Sports",
        "Eurosport 1 Czechia" to "Sports",
        "Eurosport 1 Germany" to "Sports",
        "Eurosport 1 Hungary" to "Sports",
        "Eurosport 1 Italy (720p)" to "Sports",
        "Eurosport 1 Portugal" to "Sports",
        "Eurosport 1 Romania" to "Sports",
        "Eurosport 1 Russia (1080p)" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Eurosport 1 Serbia" to "Sports",
        "Eurosport 1 Spain (576p)" to "Sports",
        "Eurosport 1 Turkiye (1080p)" to "Sports",
        "Eurosport 1 UK (720p)" to "Sports",
        "Eurosport 1 Polska (1080p)" to "Sports",
        "Eurosport 2 (1080p)" to "Sports",
        "Eurosport 2 Bulgaria" to "Sports",
        "Eurosport 2 Czechia" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Eurosport 2 Germany" to "Sports",
        "Eurosport 2 Hungary" to "Sports",
        "Eurosport 2 Italy (540p)" to "Sports",
        "Eurosport 2 Portugal" to "Sports",
        "Eurosport 2 Romania" to "Sports",
        "Eurosport 2 Russia (1080p)" to "Sports",
        "Eurosport 2 Spain (1080p)" to "Sports",
        "Eurosport 2 Turkiye" to "Sports",
        "Eurosport 2 UK (540p)" to "Sports",
        "Eurosport 2 Polska (1080p)" to "Sports",
        "Eurosport 3 Polska (1080p)" to "Sports",
        "like Gecko) Chrome/130.0.0.0 Safari/537.36\" group-title=\"Sports\",Eurosport 4K Czechia" to "Sports",
        "Eurosport 4 Polska (1080p)" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Eurosport (France)" to "Sports",
        "Eurosport (Norway)" to "Sports",
        "Eurovision Sport (1080p)" to "Sports",
        "Extreme Sports Channel (576p)" to "Sports",
        "F1 Channel" to "Sports",
        "Fast&FunBox" to "Sports",
        "FB TV (720p)" to "Sports",
        "FCK Lovinderne" to "Sports",
        "FIFA+ (1080p)" to "Sports",
        "FIFA+ French (720p)" to "Sports",
        "FIFA+ German (720p)" to "Sports",
        "FIFA+ Hispanic America (720p)" to "Sports",
        "FIFA+ Italy (720p)" to "Sports",
        "FIFA+ Portuguese (720p)" to "Sports",
        "FIFA+ Spain (720p)" to "Sports",
        "FIFA+ United States (720p)" to "Sports",
        "FIFA+ Women (720p)" to "Sports",
        "Fight Network (1080p)" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.3\" group-title=\"Sports\",FightBox (720p)" to "Sports",
        "FightBox HD" to "Sports",
        "FightBox Poland (576i)" to "Sports",
        "FightBox Rossiya" to "Sports",
        "FITE 24/7 (1080p)" to "Sports",
        "FloHockey (1080p)" to "Sports",
        "FloRacing (1080p)" to "Sports",
        "FON TV (1080p)" to "Sports",
        "FOX (1080p)" to "Sports",
        "FOX Central (1080p)" to "Sports",
        "FOX Central ElSalvador (1080p)" to "Sports",
        "FOX Central Guatemala (1080p)" to "Sports",
        "FOX Central Nicaragua (1080p)" to "Sports",
        "FOX Central Pamana (1080p)" to "Sports",
        "Fox Deportes (720p)" to "Sports",
        "Fox Sports 1 (720p)" to "Sports",
        "Fox Sports 2 (720p)" to "Sports",
        "Fox Sports (1080p)" to "Sports",
        "Fox Sports HD" to "Sports",
        "Fox Sports News (1080p)" to "News;Sports",
        "FTF Sports (720p)" to "Sports",
        "FTV (Bolivia) (720p)" to "Sports",
        "Fubo Sports Network (1080p)" to "Sports",
        "Fubo Sports Network HD (1080p)" to "Sports",
        "FUEL TV (1080p)" to "Sports",
        "FUEL TV AU (1080p)" to "Sports",
        "FUEL TV US (1080p) [Geo-blocked]" to "Sports",
        "Futbol (1080p)" to "Sports",
        "FUTV (1080p)" to "Sports",
        "Game+ (720p)" to "Sports",
        "GEM Fit" to "Sports",
        "Glory Kickboxing Poland (720p)" to "Sports",
        "Golazo Network (720p)" to "Sports",
        "Golf + (1080p) [Geo-blocked]" to "Sports",
        "Golf Channel (Czech Republic)" to "Sports",
        "Golf Channel (United States) (576p)" to "Sports",
        "Golf Channel Latin America (1080p)" to "Sports",
        "Hard Knocks (1080p) [Not 24/7]" to "Sports",
        "HBCU-GO Sports (720p)" to "Sports",
        "Horse TV (720p)" to "Sports",
        "HTSpor TV (1080p)" to "Sports",
        "HTV Sports (1080p)" to "Sports",
        "Inter TV (Italy) (1080p)" to "Sports",
        "InTrouble (1080p)" to "Auto;Outdoor;Sports",
        "IRIB 3 (1082p)" to "Sports",
        "ITV Deportes (720p)" to "Entertainment;Sports",
        "Jiangsu Sports & Leisure Channel (576p)" to "Sports",
        "Jordan Sport (1080p) [Geo-blocked]" to "Sports",
        "K19" to "Sports",
        "Kabaddi 24x7 (720p)" to "Sports",
        "KHL (720p)" to "Sports",
        "Kozoom TV (1080p)" to "Sports",
        "KTV Sport (1080p)" to "Sports",
        "KTV Sport Plus (1080p)" to "Sports",
        "L1 (1080p)" to "Sports",
        "L1 Max (1080p)" to "Sports",
        "like Gecko) Chrome/133.0.0.0 Safari/537.36\" group-title=\"Sports\",L'Equipe (1080p)" to "Sports",
        "Lacrosse TV (720p)" to "Sports",
        "Lazio Style Channel HD (720p)" to "Sports",
        "Loverseny kozvetites (420p)" to "Sports",
        "LRT Plius (1080p) [Geo-blocked]" to "Culture;Sports",
        "like Gecko) Chrome/120.0.0.0 Safari/537.36\" group-title=\"Sports\",M4 Sport (1080p)" to "Sports",
        "M Sports (1080p)" to "Sports",
        "M-Net Sport (720p)" to "Sports",
        "MadeinBO TV (1080p)" to "Sports",
        "Maincast Sport" to "Sports",
        "Marquee Sports Network (576p)" to "Sports",
        "Match4 (1080p)" to "Sports",
        "Match! Arena (720p)" to "Sports",
        "Match! Boets (576p)" to "Sports",
        "Match! Igra (720p)" to "Sports",
        "Match! Planeta (576p)" to "Sports",
        "Match! Premier (576p)" to "Sports",
        "Match! Strana (720p)" to "Sports",
        "Match! Ultra (1080p)" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.36x\" group-title=\"Sports\",Max Sport 1 (720p)" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.36\" group-title=\"Sports\",Max Sport 2 (720p)" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.36\" group-title=\"Sports\",Max Sport 3 (720p)" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.3\" group-title=\"Sports\",Max Sport 4" to "Sports",
        "MEGOGO Sport" to "Sports",
        "Meridiano TV (576p)" to "Sports",
        "MGG TV" to "Sports",
        "Milan TV (720p)" to "Sports",
        "MLB (720p)" to "Sports",
        "MMA TV (576p)" to "Sports",
        "MMA-TV.com (1080p)" to "Sports",
        "MNB Sport (1080p)" to "Sports",
        "Monster Jam (1080p)" to "Outdoor;Sports",
        "Monterrico TV" to "Sports",
        "More Than Sports TV (1080p)" to "Sports",
        "Movistar Deportes (1080p)" to "Sports",
        "Mpira TV (1080p)" to "Sports",
        "MRTV Sports [Not 24/7]" to "Sports",
        "Multivision Sports (720p) [Not 24/7]" to "Sports",
        "MUTV (720p)" to "Sports",
        "N Sports (1080p)" to "Sports",
        "Nautical Channel (720p)" to "Sports",
        "NBA AntenaPlay (576p)" to "Sports",
        "NBA TV (720p)" to "Sports",
        "NBC Sports NOW (1080p)" to "Sports",
        "NFL Channel (720p)" to "Sports",
        "NHL AntenaPlay (576i) [Not 24/7]" to "Sports",
        "NHL Network (1080p)" to "Sports",
        "NHRA TV (1080p)" to "Sports",
        "Okko Futbol (576p)" to "Sports",
        "Olympic Channel (1080p) [Geo-blocked]" to "Sports",
        "Oman Sports TV (1080p) [Not 24/7]" to "Sports",
        "ON Golf (1080p)" to "Sports",
        "ON Sports HD (720p)" to "Sports",
        "ON Sports+ (720p)" to "Entertainment;Sports",
        "One 2 (1080p)" to "Sports",
        "One Golf (720p)" to "Sports",
        "ORF Sport+" to "Sports",
        "Ovacion TV (720p) [Not 24/7]" to "Sports",
        "Overtime (1080p)" to "Sports",
        "Pac-12 Insider (1080p)" to "Sports",
        "PBR RidePass (720p)" to "Sports",
        "Persiana Fight" to "Sports",
        "PFL MMA (720p)" to "Sports",
        "PGA Tour (1080p)" to "Sports",
        "Pickleball Now (720p) [Geo-blocked]" to "Sports",
        "Pickleball TV (1080p) [Geo-blocked]" to "Sports",
        "PK Sports (720p)" to "Sports",
        "Pluto TV Competition" to "Sports",
        "Pluto TV Deportes" to "Sports",
        "Pluto TV E-Sports" to "Sports",
        "Pluto TV Esportes" to "Sports",
        "Pluto TV Fishing" to "Outdoor;Sports",
        "Pluto TV Handbold Highlights" to "Sports",
        "Pluto TV Handbold Live" to "Sports",
        "Pluto TV Handboll Highlights" to "Sports",
        "Pluto TV Handboll Live" to "Sports",
        "Pluto TV Snooker 900 (Sweden) (720p)" to "Sports",
        "Pluto TV Snooker 900 (Sweden) DK (720p)" to "Sports",
        "Pluto TV Snooker 900 (Sweden) NO (720p)" to "Sports",
        "Pluto TV Snooker 900 (United States)" to "Sports",
        "Pluto TV Sport (Germany)" to "Sports",
        "Pluto TV Sport (Sweden)" to "Sports",
        "Pluto TV Sport (Sweden) DK" to "Sports",
        "Pluto TV Sport (Sweden) NO" to "Sports",
        "PokerGo" to "Sports",
        "Polsat Sport Fight" to "Sports",
        "Polsat Sport Premium 1" to "Sports",
        "Polsat Sport Premium 2" to "Sports",
        "Premier Sports 2 (1080p)" to "Sports",
        "Premier Sports (1080p)" to "Sports",
        "Prima PPV 3 (576p)" to "Sports",
        "Prima Sport 1 (576p)" to "Sports",
        "Prima Sport 2 (576p)" to "Sports",
        "Prima Sport 3 (576p)" to "Sports",
        "Prima Sport 4 (576p)" to "Sports",
        "Prima Sport 4 HD" to "Sports",
        "Prima Sport Czechia" to "Sports",
        "Prime (Syria) (1080p)" to "General;Sports",
        "PTV Sports (1080p)" to "Sports",
        "QazSport (480p) [Geo-blocked]" to "Sports",
        "RACER International (1080p)" to "Sports",
        "Racer Network (1080p)" to "Sports",
        "Racer Select (1080p)" to "Sports",
        "like Gecko) Chrome/120.0.0.0 Safari/537.36\" group-title=\"Sports\",Radio Turrialba TV Sports (720p) [Not 24/7]" to "Sports",
        "Radio TV Serie A" to "Sports",
        "Rally TV (1080p)" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Real Madrid TV (1080p)" to "Sports",
        "Real Madrid TV English" to "Sports",
        "Realitatea Sportiva (720p)" to "Sports",
        "Red Bull TV (1080p)" to "Outdoor;Sports",
        "Red Bull TV AU (1080p)" to "Outdoor;Sports",
        "Red Bull TV BR (1080p)" to "Outdoor;Sports",
        "Red Bull TV DE (1080p)" to "Outdoor;Sports",
        "Red Bull TV ES (1080p)" to "Outdoor;Sports",
        "Red Bull TV SD (1080p)" to "Outdoor;Sports",
        "Red Bull TV UK (1080p)" to "Outdoor;Sports",
        "Red Bull TV US (1080p)" to "Outdoor;Sports",
        "REV'N Action (720p) [Geo-blocked]" to "Auto;Outdoor;Series;Sports",
        "Right Now TV (720p)" to "Entertainment;Sports",
        "RTSH Sport (1080p)" to "Sports",
        "Russian Extreme (576p)" to "Sports",
        "San Marino RTV Sport (720p)" to "Sports",
        "Setanta Sports 3 (1080p)" to "Sports",
        "Setanta Sports+ Georgia (1080p)" to "Sports",
        "Shandong TV Sports Channel (1080p) [Geo-blocked]" to "Sports",
        "Sharjah Sports (1080p) [Geo-blocked]" to "Sports",
        "SKI TV (1080p) [Not 24/7]" to "Sports",
        "Sky Racing 1 (720p)" to "Sports",
        "Sky Racing 2 (720p) [Geo-blocked]" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Sky Sport F1 (Germany)" to "Sports",
        "Sky Sport F1 (Italy)" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Sky Sport Golf" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Sky Sport Mix" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Sky Sport News" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Sky Sport Tennis" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Sky Sport Top Event" to "Sports",
        "Sky Sports 1 (1080p)" to "Sports",
        "Sky Sports 2 (1080p)" to "Sports",
        "like Gecko) Chrome/155.0.0.0 Safari/537.36\" group-title=\"Sports\",Sky Sports F1 (720p)" to "Sports",
        "Sky Sports Football" to "Sports",
        "Sky Sports News (Ireland) (720p)" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Sky Sports News (United Kingdom) (576p)" to "Sports",
        "like Gecko) Chrome/155.0.0.0 Safari/537.36\" group-title=\"Sports\",Sky Sports NFL (720p)" to "Sports",
        "Slopes TV (720p)" to "Sports",
        "SOS Kanal Plus (1080p)" to "Sports",
        "like Gecko) Chrome/130.0.0.0 Safari/537.36\" group-title=\"Sports\",Spiler 1" to "Sports",
        "like Gecko) Chrome/130.0.0.0 Safari/537.36\" group-title=\"Sports\",Spiler 2" to "Sports",
        "like Gecko) Chrome/124.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport1 (Czech Republic)" to "Sports",
        "Sport1 (Czech Republic) HD" to "Sports",
        "Sport1 (Germany) (540p)" to "Sports",
        "like Gecko) Chrome/120.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport 1 (Hungary)" to "Sports",
        "Sport 1 (Slovakia)" to "Sports",
        "like Gecko) Chrome/124.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport2" to "Sports",
        "Sport2 HD" to "Sports",
        "like Gecko) Chrome/120.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport 2 (Hungary)" to "Sports",
        "Sport 2 (Slovakia)" to "Sports",
        "Sport (Kyrgyzstan) (480p) [Not 24/7]" to "Sports",
        "Sport (Slovakia) (1080p)" to "Sports",
        "Sport Extra (576p)" to "Sports",
        "Sport Total FM (576i)" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport TV1" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport TV2" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport TV5" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport TV6" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport TV7" to "Sports",
        "Sport TV (1080p)" to "Sports",
        "like Gecko) Chrome/149.0.0.0 Safari/537.36\" group-title=\"Sports\",Sport TV+" to "Sports",
        "Sport+ Qazaqstan (1080p)" to "Sports",
        "Sportitalia 24 (720p) [Geo-blocked]" to "Sports",
        "Sportitalia (1080p)" to "Sports",
        "Sportitalia Motori (720p) [Geo-blocked]" to "Sports",
        "Sportitalia Solocalcio (1080p)" to "Sports",
        "Sportivnyy (1080p)" to "Sports",
        "Sports First TV (1080p)" to "Sports",
        "Sports Television (1080p) [Not 24/7]" to "Sports",
        "SportsGrid (1080p)" to "Sports",
        "SportsMax News (1080p)" to "Sports",
        "SporTV 2 (1080p)" to "Sports",
        "SporTV 3 (1080p)" to "Sports",
        "Sporty TV" to "Sports",
        "Sqala TV (720p)" to "Sports",
        "Stadium (1080p)" to "Sports",
        "Star Sports Khel (1080p)" to "Sports",
        "Start Triumf (1080p)" to "Sports",
        "Strongman (720p)" to "Sports",
        "Strongman UK (720p)" to "Sports",
        "Strongman Champions League (1080p)" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",SuperTennis" to "Sports",
        "Suspilne. Sport [Geo-blocked]" to "Sports",
        "Swerve Combat (1080p)" to "Sports",
        "Swerve Sports (720p)" to "Sports",
        "T Sports 7 (240p)" to "Sports",
        "T Sports (1080p)" to "Sports",
        "Talent TV (720p)" to "Sports",
        "talkSPORT (1080p)" to "Sports",
        "TAP Sports (1080p) [Geo-blocked]" to "Sports",
        "TDM Sports (720p)" to "Sports",
        "Teledeporte (720p) [Geo-blocked]" to "Sports",
        "Ten Sports Pakistan" to "Sports",
        "Tennis Channel 2 (1080p)" to "Sports",
        "Tennis Channel (1080p)" to "Sports",
        "Tennis Channel +2 (720p)" to "Sports",
        "The Cycling Channel" to "Sports",
        "Tigo Sports (Bolivia) (1080p)" to "Sports",
        "Tigo Sports (Honduras) (1080p)" to "Sports",
        "like Geck0) Chrome/102.0.0.0 Safari/537.37\" group-title=\"Sports\",Tigo Sports+ (1280p)" to "Sports",
        "Tivibu Spor (1080p)" to "Sports",
        "TJK TV 2 (1080p) [Not 24/7]" to "Sports",
        "TJK TV (1080p)" to "Sports",
        "TNT Sports (Argentina)" to "Sports",
        "TNT Sports (Argentina) SD (576p)" to "Sports",
        "TNT Sports (Chile) (480p)" to "Sports",
        "TNT Sports Premium ArgentinaHD (1080p)" to "Sports",
        "TNT Sports Premium HD" to "Sports",
        "Tour Spot TV (1280p) [Not 24/7]" to "Sports",
        "TR Sport (480p)" to "Sports",
        "Trace Sport Stars (1080p)" to "Sports",
        "like Gecko) Chrome/156.0.0.0 Safari/537.36\" group-title=\"Sports\",Trace Sport Stars SD" to "Sports",
        "TRT Spor (720p)" to "Sports",
        "TRT Spor Yildiz (1440p) [Geo-blocked]" to "Sports",
        "TSN The Ocho (1080p)" to "Sports",
        "Turf Movil (720p)" to "Sports",
        "Turkmenistan Sport (406p) [Not 24/7]" to "Sports",
        "TV 2 Sport" to "Sports",
        "TV Cuatro 4.3 (1080p)" to "Sports",
        "TVMatic Fight (720p)" to "Sports",
        "TVP Sport (720p)" to "Sports",
        "TVR Sport (1440p)" to "General;Sports",
        "TVRI Sport (1080p)" to "Sports",
        "TVS Bowling Network (720p)" to "Sports",
        "TVS Boxing (360p)" to "Sports",
        "TVS Classic Sports (360p)" to "Sports",
        "TVS Sports (720p) [Not 24/7]" to "Sports",
        "TVS Sports Bureau (720p)" to "Sports",
        "TVS Turbo (360p)" to "Sports",
        "TVS Women Sports (720p)" to "Sports",
        "TyC Sports (1080p)" to "Sports",
        "TyC Sports USA" to "Sports",
        "Unbeaten (1080p)" to "Sports",
        "UPL.TV" to "Sports",
        "USA Network (720p)" to "Comedy;Movies;Series;Sports",
        "V Sport Golf" to "Sports",
        "Varzesh TV (1082p)" to "Sports",
        "viju+ Sport (576p)" to "Sports",
        "Vinh Long TV 4 (720p)" to "Culture;Entertainment;Sports;Travel",
        "Vinx TV (1080p)" to "Sports",
        "Vital Drive" to "Sports",
        "Volleyball (1080p)" to "Sports",
        "VTV6 (720p)" to "Sports",
        "VTV Plus (1080p)" to "Sports",
        "W-Sport" to "Sports",
        "WAPA-TV 4.2 (720p) [Not 24/7]" to "Sports",
        "Willow (720p)" to "Sports",
        "Willow Sports (1080p)" to "Sports",
        "Win Sports (1080p)" to "Sports",
        "Win+ Futbol (1080p)" to "Sports",
        "World of Freesports (1080p)" to "Sports",
        "World Poker Tour (1080p)" to "Sports",
        "World Poker Tour Germany" to "Sports",
        "World Poker Tour Poland (1080p)" to "Sports",
        "World Poker Tour UK (1080p)" to "Sports",
        "XFC TV (720p)" to "Sports",
        "YES" to "Culture;Entertainment;Sports",
    )

    /** The catalogue as channels. */
    private fun channels(): List<Channel> = catalogue.mapIndexed { index, (name, group) ->
        Channel(
            id = "ch-$index",
            name = name,
            url = "https://a.example/$index.m3u8",
            group = group,
        )
    }

    @Test
    fun `the catalogue fixture is the size of the real one`() {
        assertEquals(513, catalogue.size)
    }

    @Test
    fun `sorting the whole catalogue stays well inside its budget`() {
        val channels = channels()

        // One warm-up pass, so the measurement is of the steady state rather
        // than of the class-loading cost of the first run.
        ChannelSorter.sort(channels, ChannelOrder.FEATURED)

        val started = System.nanoTime()
        val sorted = ChannelSorter.sort(channels, ChannelOrder.FEATURED)
        val elapsedMillis = (System.nanoTime() - started) / 1_000_000

        assertEquals(channels.size, sorted.size)

        assertTrue(
            "sorting the catalogue took ${elapsedMillis}ms, which is over the budget",
            elapsedMillis < SORT_BUDGET_MS,
        )
    }

    @Test
    fun `the name lookup compiles no patterns while it is used`() {
        // This is the assertion that matters, and it does not depend on how
        // fast the machine is. The lookup used to build a fresh regular
        // expression for every alias and every club, for every channel it
        // was asked about — so a single sort of the sports catalogue
        // compiled tens of thousands of them, and on a mid-range phone that
        // was several seconds of blocked main thread.
        //
        // The patterns are compiled once, when the registry is loaded. Using
        // the lookup must not compile any more of them.
        val channels = channels()

        // Warm the lookup up, so the first call's class loading is not
        // counted as a compilation.
        Competitions.of("Sky Sports Premier League")
        Competitions.ofClub("Bayern TV")

        val before = Competitions.compiledPatternCount()

        for (channel in channels) {
            ChannelSorter.channelCompetition(channel)
        }

        val after = Competitions.compiledPatternCount()

        assertEquals(
            "the lookup compiled ${after - before} patterns while it was used, " +
                "which means the patterns are being rebuilt per comparison",
            before,
            after,
        )
    }

    @Test
    fun `sorting by every order stays inside the budget`() {
        val channels = channels()

        for (order in ChannelOrder.entries) {
            ChannelSorter.sort(channels, order)

            val started = System.nanoTime()
            ChannelSorter.sort(channels, order)
            val elapsedMillis = (System.nanoTime() - started) / 1_000_000

            assertTrue(
                "sorting by $order took ${elapsedMillis}ms, which is over the budget",
                elapsedMillis < SORT_BUDGET_MS,
            )
        }
    }

    @Test
    fun `the competition lookup is fast enough to run per channel`() {
        val channels = channels()

        Competitions.of("Sky Sports Premier League")
        Competitions.ofClub("Bayern TV")

        val started = System.nanoTime()
        for (channel in channels) {
            ChannelSorter.channelCompetition(channel)
        }
        val elapsedMillis = (System.nanoTime() - started) / 1_000_000

        assertTrue(
            "the competition lookup took ${elapsedMillis}ms, which is over the budget",
            elapsedMillis < SORT_BUDGET_MS,
        )
    }

    @Test
    fun `the category pills are cheap to build`() {
        val channels = channels()

        ChannelSorter.categoryPills(channels)

        val started = System.nanoTime()
        ChannelSorter.categoryPills(channels)
        val elapsedMillis = (System.nanoTime() - started) / 1_000_000

        assertTrue(
            "the category pills took ${elapsedMillis}ms, which is over the budget",
            elapsedMillis < SORT_BUDGET_MS,
        )
    }

    @Test
    fun `the lookup holds a fixed number of patterns and never grows`() {
        // The registry's patterns are compiled once, when the registry is
        // loaded. The count of them is fixed from then on — so a lookup
        // that asked for a fresh pattern would move the count, and this
        // assertion catches it.
        //
        // The assertion is written as "the count did not move" rather than
        // "the count is N", because the number of aliases changes whenever
        // a competition is added to the registry. What must not change is
        // the count *after* the registry has been loaded.
        val warm = Competitions.compiledPatternCount()

        // A few different kinds of lookup, so every matcher list is used.
        Competitions.of("Sky Sports Premier League")
        Competitions.of("beIN Sports 2 La Liga")
        Competitions.of("Eurosport Bundesliga")
        Competitions.ofClub("Bayern TV")
        Competitions.ofClub("Real Madrid TV")
        Competitions.ofClub("Inter Miami")
        Competitions.forEspnSlug("eng.1")
        Competitions.rank("ucl")

        val after = Competitions.compiledPatternCount()

        assertTrue(
            "the registry had not compiled its patterns when it was loaded",
            warm > 0,
        )

        assertEquals(
            "the lookup compiled ${after - warm} patterns while it was used, " +
                "which means the patterns are being rebuilt per comparison",
            warm,
            after,
        )
    }

    @Test
    fun `the whole startup path stays inside the frame budget`() {
        val channels = channels()

        // The startup path is what the app does before it can draw its first
        // frame: build the state, filter the catalogue by the active
        // category, work out the competition of every channel, sort the
        // result, and build the category pills.
        //
        // This is the test that reproduces the hang. The three causes were
        // all in this path, and together they cost a mid-range phone
        // several seconds — long enough that the first frame never arrived
        // and the app sat on its loading screen forever.
        //
        // The budget is deliberately generous: a phone's CPU is several
        // times slower than the machine running the tests, and the test is
        // about the order of magnitude, not the millisecond.
        ChannelSorter.sort(channels, ChannelOrder.FEATURED)
        ChannelSorter.categoryPills(channels)

        val started = System.nanoTime()

        val narrowed = channels.filter { channel ->
            ChannelSorter.isInCategory(channel, "Sports")
        }
        val sorted = ChannelSorter.sort(narrowed, ChannelOrder.FEATURED)
        val pills = ChannelSorter.categoryPills(channels)

        val elapsedMillis = (System.nanoTime() - started) / 1_000_000

        assertEquals(narrowed.size, sorted.size)
        assertTrue(pills.isNotEmpty())

        assertTrue(
            "the startup path took ${elapsedMillis}ms, which is over the " +
                "budget — the app would be still building its first frame " +
                "when the viewer is already staring at a loading screen",
            elapsedMillis < STARTUP_BUDGET_MS,
        )
    }

    private companion object {
        /**
         * How long a pass over the whole catalogue may take.
         *
         * The fixed version measures around 170 ms for a sort of the real
         * catalogue and around 180 ms for the competition lookup alone. The
         * broken version — the one that compiled a regex per comparison —
         * measures around 1.2 s for the same sort on this machine, and
         * several seconds on a mid-range phone, which is what left the app
         * on its loading screen.
         *
         * The budget is loose on purpose. The assertion that actually
         * catches a regression is the one that checks the patterns are
         * shared, and that does not depend on the machine's speed at all.
         */
        const val SORT_BUDGET_MS = 2_000L

        /**
         * How long the whole startup path may take.
         *
         * This is the budget that matters for the loading screen: the app
         * has to build the state and draw its first frame before the viewer
         * sees anything at all, and a phone's CPU is several times slower
         * than the machine running these tests.
         *
         * The fixed version measures well under a second here. The broken
         * version — which compiled a regex per comparison, re-sorted the
         * catalogue on every recomposition, and asked for the competition
         * inside the sort's comparator — took several seconds on a phone.
         */
        const val STARTUP_BUDGET_MS = 3_000L
    }
}
