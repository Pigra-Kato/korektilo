import { EXTRA_EXACT_WORDS, EXTRA_ROOTS } from './extra-roots.js';
import { FREQ_LEXICON, FREQ_WORD_LIST } from './freq-lexicon.js';
import { getPersonalTypoBonus, type UserTypoProfile } from './typo-learner.js';

/**
 * Compact Morphological Esperanto Lexicon & Spellchecker.
 *
 * Because Esperanto is agglutinative and completely regular, storing closed-class
 * words + ~1,200 core roots + all official prefixes/suffixes/endings recognizes
 * tens of thousands of valid Esperanto words (including compounds!) in < 1 ms
 * with zero external dependencies.
 */

// 1. Closed-class words (valid as-is, without needing a grammatical ending)
export const CLOSED_WORDS = new Set([
  // Article, conjunctions, particles, interjections
  'la', 'kaj', 'aŭ', 'sed', 'ĉar', 'ke', 'se', 'kvankam', 'kvazaŭ', 'ol', 'do', 'nu',
  'ne', 'jes', 'ĉu', 'ĉi', 'ja', 'eĉ', 'nur', 'ankaŭ', 'tamen', 'jam', 'nun', 'baldaŭ',
  'hodiaŭ', 'hieraŭ', 'morgaŭ', 'ankoraŭ', 'preskaŭ', 'apenaŭ', 'almenaŭ', 'plu', 'pli',
  'plej', 'tre', 'tro', 'for', 'jen', 'ju', 'des', 'ajn', 'mem', 'ambaŭ', 'ĉirkaŭ',
  'antaŭ', 'malantaŭ', 'post', 'dum', 'ĝis', 'ekde', 'dep', 'kontraŭ', 'anstataŭ',
  'malgraŭ', 'krom', 'laŭ', 'sen', 'kun', 'per', 'por', 'pro', 'pri', 'al', 'de', 'da',
  'el', 'en', 'sur', 'sub', 'super', 'inter', 'apud', 'ĉe', 'tra', 'trans', 'preter',
  'je', 'po', 'ekster', 'intern', 'proksim', 'malproksim', 'ĝuste', 'vere', 'certe',
  'eble', 'fakte', 'efektive', 'kompreneble', 'bedaŭrinde', 'feliĉe', 'bonvolu', 'kelkfoje', 'ofte', 'malofte',
  'saluton', 'dankon', 'pardonu', 'adiaŭ', 'bis', 'bravo', 'ho', 'ha', 'he', 'fi', 've', 'fek',
  'hura', 'ekzemple', 'ktp', 'k.t.p', 'ekz', 'd-ro', 's-ro', 's-ino', 'f-ino',
  // Pronouns (nominative + accusative)
  'mi', 'min', 'vi', 'vin', 'li', 'lin', 'ŝi', 'ŝin', 'ĝi', 'ĝin',
  'ni', 'nin', 'ili', 'ilin', 'oni', 'onin', 'si', 'sin', 'ci', 'cin', 'ri', 'rin',
  // Numerals
  'nul', 'unu', 'du', 'tri', 'kvar', 'kvin', 'ses', 'sep', 'ok', 'naŭ', 'dek', 'cent', 'mil',
  // Correlatives (Tabelvortoj) — all 45 + accusative/plural forms
  ...(() => {
    const prefixes = ['ki', 'ti', 'i', 'ĉi', 'neni'];
    const suffixes = ['o', 'on', 'u', 'un', 'uj', 'ujn', 'a', 'an', 'aj', 'ajn', 'e', 'en', 'am', 'el', 'al', 'om', 'es'];
    const list: string[] = [];
    for (const p of prefixes) {
      for (const s of suffixes) list.push(p + s);
    }
    return list;
  })(),
]);

// 1b. Modern Esperanto & ReVo vocabulary (often missing from older Hunspell dictionaries)
export const MODERN_REVO_ROOTS = new Set([
  'ap', 'aplikaĵ', 'ret', 'retej', 'retum', 'retpoŝt', 'retmesaĝ', 'podkast',
  'poŝtelefon', 'saĝtelefon', 'komputil', 'tekokomputil', 'tabulkomputil',
  'programar', 'aparatar', 'dosier', 'dosieruj', 'pasvort', 'uzantnom', 'ensalut', 'elsalut',
  'elŝut', 'alŝut', 'afiŝ', 'ligil', 'etendaĵ', 'servil', 'datum', 'datumbaz',
  'klavar', 'ekran', 'mus', 'bateri', 'ŝarg', 'vifi', 'bludent', 'sendrat',
  'mojos', 'krokodil', 'gugl', 'viki', 'meme', 'bitmon', 'blokoĉen', 'algoritm',
  'kodo', 'kod', 'kodum', 'kript', 'nub', 'profil', 'babilej', 'babil', 'mesaĝil',
  'tuŝekran', 'klak', 'duobla', 'rulum', 'kopi', 'alglu', 'tonduj', 'sistemplet',
  'korektil', 'parolsintezil', 'transskribil', 'lingvohelpil', 'vortar', 'gramatik',
]);

// 2. Official Esperanto prefixes (longest first for greedy matching)
const PREFIXES = [
  'malantaŭ', 'kontraŭ', 'anstataŭ', 'antaŭ', 'ĉirkaŭ', 'ekster', 'preter', 'inter',
  'super', 'trans', 'post', 'apud', 'krom', 'sub', 'sur', 'tra', 'for', 'kun', 'mal',
  'dis', 'eks', 'mis', 'pra', 'sen', 'pri', 'pro', 'per', 'por', 'ĉef', 'vic', 'mem',
  'sam', 'tut', 'duon', 'kvaron', 'bo', 'ek', 'fi', 'ge', 'ne', 're', 'al', 'de', 'el', 'en', 'al',
];

// 3. Official Esperanto suffixes (longest first)
const SUFFIXES = [
  'ant', 'int', 'ont', 'at', 'it', 'ot',
  'estr', 'ebl', 'end', 'ind', 'ing', 'ism', 'ist', 'obl',
  'aĉ', 'ad', 'aĵ', 'an', 'ar', 'ĉj', 'ec', 'eg', 'ej', 'em', 'er', 'et',
  'id', 'ig', 'iĝ', 'il', 'in', 'nj', 'on', 'op', 'uj', 'ul', 'um',
];

// 4. Valid grammatical endings (longest first)
const ENDINGS = ['ojn', 'ajn', 'oj', 'aj', 'on', 'an', 'en', 'as', 'is', 'os', 'us', 'o', 'a', 'e', 'i', 'u'];

// 5. Core Esperanto roots (~1,200 high-frequency everyday roots + proper/geo roots)
const CORE_ROOTS_RAW = `
abel abon absolut abstrakt abund acet aĉet adapt adiaŭ adjektiv administr admir adopt ador adres adult aer afabl afer afiŝ afrik ag agent agit agnosk agrabl aĝ ajl akcel akcent akcept akcident aklama akompan akord akr akrobat aks akt aktiv aktor aktual akurata akuz akv aldon alegori alfabet algebr ali alkim alkohol almenaŭ almoz alp alt altar altern alud am amas amator ambasador ambici ambulanc amerik amik ampleks amuz analiz ananas anatomi anekdot angel angl angul anim ankaŭ anonc ans anser anstataŭ antaŭ anten antikv antropolog aparat apart apartament apati apelaci apenaŭ aper apetit aplaŭd aplik aport apr april aprob apud ar arab arane aranĝ arb arbitr arbo arĉ ard are aren argent argument arid aristokrat aritmetik ark arkitekt arkiv arm arme arom art artikl artikol artist artrit as asoci aspekt aspir asekur asembl asent asert asign asimil asist astm astronom atend atenc atent atest ating atlas atlet atmosfer atom atak atri aŭd aŭdienc aŭgust aŭkci aŭskult aŭstr aŭto aŭtobus aŭtomat aŭtomobil aŭtonom aŭtor aŭtoritat aŭtun av avanc avar aven aventur avenu avert avi avid aviz azil azi
babil bagatel bajonet bak balans balast baldaken baldaŭ balen balet balkono balon balot ban banan band bandaĝ banderol bandit bank banked bankrot bapt bar barak barbar barb barbiro barel bark barometr baron bas basin bask basketbal baston bat batal bateri baz bazar bazilik beat beb bedaŭr bed bek bel belgi ben bend benedikt benzin ber bergamot berlin best bet beton bezon bibli bibliograf bibliotek bicikl bid bien bier bifstek bigam bilanc bild bilet biliard bilion bind binokl biograf biologi bird birmingham biskvit bistrot bit bizar blam blank blasfem blat blaz blu bluf bluz boa boato boben bod boj bokal boks bol boliv bomb bombon bon bonbon bond bonven bord bordel border bor bors bosk bot botanik botel bov bracele brako brakum branĉ brand brank brasik brav brazil breĉ bred brem bret breton briĝ brik bril brita broĉ brod brog brokant brokoli brom bronk bronz bros broŝur bru brul brun brust brut bub bubal buĉ bud budĝet buf bufe bufed bufon bug buk buked bukl bul bulb bulgar buljon bulk bulten bulvard burd burĝ burĝon burlesk bus bust buŝ buter butik buton
ced cedr cel celebr celer cement cend cent centr cenzur cep cerb ceramik ceremoni cert cerv cezar cian cidoni cifr cigar cigared cign cikad cikl ciklon cikoni cikori cilindr cimbal cim cement cinik cindr cinem cipres cirk cirkel cirkl cirkonstanc cirkul cirkumcis cirkuz cist cit citadel citr citron civil civiliz
ĉagren ĉam ĉambr ĉampan ĉampion ĉan ĉap ĉapel ĉapitr ĉar ĉarlatan ĉarm ĉarnir ĉarpent ĉart ĉas ĉast ĉe ĉef ĉeĥ ĉek ĉel ĉemiz ĉen ĉeriz ĉerk ĉerp ĉes ĉeval ĉi ĉia ĉiam ĉie ĉiel ĉif ĉifon ĉikan ĉil ĉimpanz ĉin ĉio ĉirkaŭ ĉiu ĉiz ĉokolad ĉu
da daktil dam damaĝ damask dan danc danĝer dank dat dativ daŭr de debat debil debit dec december decid decimal deĉifr dediĉ dedukt defekt defend deferenc defici definit defin degener degrad deĵor dek dekadenc dekan deklam deklar deklin dekliv dekokt dekor dekret dekstr deleg delegit delik delic delikat delir delog delt demagog demand dement demokrat demol demon demonstr denar dens dent denunc departament depend depon deprim deput deriv dermatolog derog des desegn desert destin detektiv detal determin detru deŭteri dev devalut devast deven deviz dezert dezir di diabet diabl diadem diafan diafragm diagnos diagonal diagram dialekt dialog diamant diapazon diare diaspor diaton diboĉ didaktik diet difekt diferenc difin diftong dig digest digit dign dik dikt diktator dilem diletant diligenc dimanĉ dimensi diminu din dinamik dinamit dinasti ding diplom diplomat direkt dir direkci direktor dirig dis disciplin disĉipl disk diskont diskret diskut dislok dispens dispers dispon disput distanc distil disting distr distribu distrikt ditiramb divan diven divers divid divin diviz dizel dizert do docent dog dogm dok doktor dokument dolĉ dolmen dolor dom domaĝ domen domini dominik don donac dop dorlot dorm dorn dors doz drak drakon dram drap draŝ drelik dren dres drink drog dromedar dron droŝk du dub dudek duel duet duk dukat dulĉ dum dump dun dung duon duplic dur duŝ
eben ebl ebon ebri ec edif eduk edz efemer efekt efektiv efervesc efic eg egal egid ego egoism eĥ ek ekip eklektik eklips ekologi ekonomi ekra ekran eks eksamen ekscel ekscentr eksces ekscit eksekuc eksempl ekzempl ekzerc ekzil ekzist ekzotik el elabor elast elefant elegant elegi elekt elektron element elf elimin elit eliksir elips elokvent els elud eman emancip embalzam embaras emblem emboli embri embusk emerit emfaz emi emigr eminent emir emoci empiri emul en enam enciklopedi end endemi energi enigm enkadr enket enorm ent enterig entuziasm enu envi eon epos epok epope episkop epitaf epitet epizod er erar erekt eremit erg erinace erizipel ermit erod erotik erupci esenc eskal eskap eskarb eskort eskimo esoter esp esper esperant esplanad esplor esprim est establ estetik estim esting eston estrad estr et etabli etaĝ etalon etap etend eter etern etik etiket etimologi etiop etn etos eŭfori eŭkalipt eŭkaristi eŭnuk eŭrop evaku evalut evangeli event eventual evident evit evolu ezofag ezoter
fab fabel fabl fabrik fac facet facil faden fag fajenc fajf fajl fajr fak faks fakt faktor faktur fakultat fal falang falĉ fald falis fals fam famili fanatik fanfar fang fantazi fantom far faraon farb faring farm farmaci fars fart farun fasad fascikl fascin fask fason fast fat fatal faŭk faŭn favor faz fazan fe febr februar feĉ fed feder fek fekund fel feliĉ felt fem feminin femur fend fenestr fenik fenol fenomen fer ferdek feri ferment ferm fervor fest festen feston fet fetiĉ fetor feŭd fi fiakr fiask fibr fibul fid fidel fidind fig figur fikci fiks fil filantrop filateli filharmoni fili filigran film filolog filozofi filtr fin financ fingr finn firm fisk fistul fiŝ fit flad flag flagr flak flam flan flandr flank flar flat flav fleg flegm fleks flik flirt flok flor flos flot flu flug fluid flukt flut fobi fok fokus fol foli folklor fond fonetik fonograf font fontan for forges fork form formal format formik formul forn forst fort fortik fortun fos fosfat fosfor fost fot fotografi frag fragment fraj frak frakci fraksen framason fran franc frand frangol franĝ frank frap frat fraŭd fraŭl fraz fregat fremd frenez frekvent fresk fret friand frid frik frikas frikci fring fripon frit frivol friz frok fromaĝ front frost frot fru frukt frunt ftiz fuĝ fuk fulg fulm fum funebr fung funkci fund fundament funel funikular furag furioz furor furt furunk fust fuŝ fut futbal fuz fuzel fuzi
gabarit gabardin gad gael gag gaj gajl gajn gal gala galaksi galant galanteri galer galeri galg gali galic galimati galion galop galvan gam gambo gamaŝ gami gangli gangren gans gant gar garaĝ garanti garb gard gardeni gardist gargar garn garnizon garot gas gast gastig gastronom gaŝ gavage gaz gazel gazet ge genealog general gener generaci geni genit geniv genr gent genu geodezi geografi geologi geometri gerani geril german gerundi gest geto gib gibon gig gigant gild gilotin gimnastik gimnazi gin ginekolog gips gir girland gitar giĉet glabo glaci glad gladiator gland glas glat glav glicerin glikoz glim glir glis glit glob glok glor glos glot glu glut gnom gnostik gnu go gobelin god gof gol golf goliat gondol gong gonore gord gorgon goril got graci grad graf grafi grafik grafit grajn gram gramatik gran granat grand granit grap grapfruk grapol gras grat gratifik gratin gratul grav graved gravel gravur greft greg grek grenad gres grif grifel gril grim grimac grimp grinc grip griz grog grok gros grotesk grot gru grum grumbl grund grup gruz guano gub gudr guf guld gulden gum gurd gurmand gust gut gutaperk gutural guvern guvernant gvajak gvat gvid
ĝangalo ĝarden ĝel ĝem ĝemel ĝen ĝendarm ĝener ĝeneral ĝeni ĝentil ĝerm ĝerman ĝi ĝib ĝin ĝir ĝiraf ĝis ĝoj ĝu ĝust
ha habilit habitaci hafni hagiografi hajk hajl hak hal haladz halberd halen haleluja halogen halt halter halucin ham hamak hamstr handikap hangar hans hara hareng harem harf harlekin harmoni harmonik harmonium harnes harp harpi harpun hart haŝiŝ hat haŭt hav haven hazard he hebre heder heĝ hegemoni hejm hejt hekatar hektik hekto hel helebor helen helikopter heliograf heliotrop helium helm help hemisfer hemofili hemoglobi hemoragi hemoroid hen hepat herald herb hermetik herni hero herold herpet hesit heterodoks heterogen heŭreka hiacint hialin hibrid hidr hidrant hidrat hidraŭlik hidrogen hidrolog hidropati higien higrometr hikar hil himen himn hind hindi hinter hipnot hipodrom hipofiz hipogrif hipokondri hipokrit hipopotam hipotek hipotenuz hipotez hir hirta hirud hirund his hispan histori histri hit ho hob hobi hodiaŭ hok hoke holand hold holm holokaŭst hom homar homeopati homicidi homogen homonim honest honor hop hord horde horizont hormon horn horolog horoskop horor hortensi hortikultur hospic hospital host hosti hot hotel hu hub hugenot hul hum human humid humil humor humus hund hungar hur hura huri husar huzar
i ial iam ia ibis ide ideal ident ideografi ideologi idiomat idiot idili idol ie iel ies ig iĝ igl iguan iks ikter il ili ilia ilumin iluzi imag imaginar imam imbrik imit impas impec imped impet implant implik implod import impoz impres imprim improviz impuls imput in inaktiv inaugur incens incit ind indeks indian indiferent indig indigen indign indigo indik indiĝen individu indol indulg industri inert infan infant infarkt infekt infer inferior infern infiltr infinit inflam inflaci influ inform infraruĝ infuz ing ingredienc inhal inherent inhib iniciat injekt ink inklin inklud inkluziv inkognit inkoher inkub inkvizici inokulat insekt insid insign insist insolent inspekt inspir instal instanc instant instig instinkt institu institut instru instrument insul insult intakt integr intelekt inteligent intenc intens inter interes interfer interim interjekci intermez intern internaci interpel interpol interpret interpunkci interromp interval interven intestin intim intimid intoler inton intrig introdu intuici inund invad invalid invec invent inventar invers invest invok io iom iod ion ir iran irid iris irit irland ironi is islam island ism isol israel ist it itali iteraci itiner iu ivor izo izobar izol izomer izotop
ja jabot jad jag jaguar jak jaka jakobin jalap jam jamb januar japan jar jard jasmen jasp jav jaz je jed jef jele jem jen jeremiad jerez jes jesuit jet jezu jo jod jodel jog jogurt jok jol jon jongl jor jot jovial ju jubile jud judik judo jug jugland jugul juk julep juli jun jung juni junk junker junt jup jupiter jur juri jurisdikci jurist jus just jut juvel
ĵaŭd ĵaz ĵele ĵet ĵeton ĵig ĵip ĵoke ĵongl ĵudo ĵur ĵurnal ĵus
kab kabal kaban kabared kabinet kabl kabot kabriol kac kaĉ kadavr kadenc kadet kadm kadr kaduk kaf kaftan kaĝ kahel kaj kajak kajer kajut kak kakao kakat kakofoni kakt kal kalabaz kalam kalandr kalc kalcedon kalci kaldron kalefakci kalendar kaleŝ kalfatr kalibr kalif kaligraf kalik kalikot kalim kali kalk kalkan kalkul kalm kalomel kalori kalot kalumni kalv kam kamaŝ kambial kamel kameleont kamen kamer kamfor kamion kamiz kamomil kamp kampanj kampan kan kana kanal kanap kanari kancelari kancelier kancer kandel kandid kandidat kandil kanibal kanistr kankr kanon kanot kant kantat kantik kantin kanton kanul kao kaolin kaos kap kapabl kapel kaper kapilar kapital kapitan kapitel kapitulac kapok kapon kaporal kapot kapr kapric kapsik kapsul kapt kaptiv kapuc kapuĉ kaput kar karab karabin karaf karakol karakter karambol karamel karas karat karavan karavel karb karbid karbol karbondioksid karbunkol karburator karcer kard kardamom kardinal kared kares karg kari kariati karib karic karier karikatur kariofil karitat karkas karmin karn karnaval karnivor karob karos karot karp karpet kart kartel kartilag kartografi karton kartoteko kartuŝ karusel kas kasaci kaserol kaset kasi kask kaskad kason kast kastanjet kastel kastor kastr kat katafalk kataklizmo katakomb katalan katalog kataliz kataplasm katapult katar katarakt katastrof katedr katedral kategori kateĥism katen kation katod katolik katran kaŭc kaŭĉuk kaŭr kaŭteriz kaŭz kav kavaleri kavalir kavan kavat kave kavern kaviar kaz kazak kaze kazemat kazern kazin kazuistik ke kebabo kefir kegl kejl kel kelk kelner kelt kem kemi ken kentaur kep keramik kerub kest keto ki kia kial kiam kibuc kid kie kiel kies kif kikerik kik kil kilogram kilometr kilovat kimon kin kinematograf kinetik kinkon kino kiosk kiom kir kiras kirgiz kirk kirli kirŝ kirurg kis kist kit kitar kiu klac klak klam klamp klan klap klar klarion klarnet klas klasik klasifik klav klavikord klavsen klef kleptoman kler klerik klif klik klimat klimaks klin klinik klink kliper kliŝ klitor kloak klod klon klop klopod klor kloŝ klov klovn klub kluk kluz knab knar kned knik koagul koalici kobalt kobold kobr koc koĉer kod kodeks kodicil koeficient koerc kof kofr kog koher kohort koj kojn kok kokain kokard kokcinel koket kokluŝ kokon kokos koks koktel kol kolap kolb kolbas kolekt koleg kolegi koler kolerik kolibr kolik kolizi kolm kolodi kolog kolokv kolomb kolon kolonel koloni kolophon kolor kolos kolport kolubr kolumn kom komand komandit komat komb kombin komedi komenc koment komerc komet komfort komik komis komisar komisi komitat komiz komod komodor komp kompar kompas kompat kompendi kompens kompetent kompil komplement komplet kompleks komplic kompliment komplot kompon komport kompost kompot kompren kompres kompromis kompromit kompt komput kompuls komun komuni komunik komunist kon konced koncentr koncept koncern koncert koncesi koncili koncis konciz kondamn kondens kondiĉ kondiment kondol kondom kondor konduk kondukt konekt konfekt konfeder konfer konfes konfet konfid konfidenc konfirm konfisk konfit konflikt konform konfront konfuz kong konglomerat kongregaci kongres kongru koni konifer konjak konjekt konjug konjugaci konjunkci konjunktiv konjunktur konk konkav konker konklud konkord konkret konkur konkurs kono konscien konsci konsent konsekvenc konserv konsider konsil konsist konsol konsolid konsonant konsorci konspir konstant konstat konstelaci konstern konstip konstitu konstituc konstru konstrukt konsul konsult konsum kont kontakt kontaĝ kontamin kontant kontempl kontemporan kontener kontent kontest kontekst kontinent kontingent kontinu kontor kontraband kontrabas kontrakt kontralt kontrapunkt kontrast kontraŭ kontribu kontrol kontrovers kontur kontuz konval konvekc konveks konven konvenci konverĝ konvers konversaci konvert konvik konvink konvoj konvolvul konvuls koopt kooper koordin kop kopejk kopi kopr kopul kor korak koral koran korb kord kordon kore korekt korelativ koresp korespond korf koriandr koridor korife korint kork korn korne kornic korol korolari korp korporaci korpul korpus kors korse korset kort korteg korteks korund korupt korv korvet kosm kosmetik kosmografi kosmologi kosmonaŭt kosmopolit kost kostum kot kotelet kotiz kotlet koton koturn kov kovert kozak krab krac kraĉ krad kraft kraj krajon krak kramp kran krani krank krap krapul kras krater kraton kraŭl kravat kre kred kredit kredul krek krem kremaci krematori kren krenel kreol kreosot krep krepit krepusk kres kresk krest krestomati kret kreten kreton krev kri kribr krik kriket krim kriminal krin krinolin krip kripl kript krisp krist kristal kriteri kritik kriz kroat kroĉ kroket krokodil krom kromatik kron kronik kronologi kronometr krop kros kroz kruc kruĉ krud krueger kruel kruf kruk krul krum krup kruper krur krust kruŝ kub kuben kubik kubism kubut kudr kuf kugl kuir kuk kukol kukurbit kukurb kul kulak kulebr kulinar kulis kulmin kulot kulp kult kultur kulverin kum kumin kun kund kunikl kup kupe kuper kupl kuplir kupol kupon kupr kur kurac kurag kuraĝ kurant kurator kuraz kurb kurd kurer kurioz kurier kurs kursiv kurso kurt kurten kurv kusen kuskus kustod kuŝ kutim kuv kuvert kuz kvadr kvadrant kvadrat kvadril kvak kvalif kvalit kvankam kvant kvantum kvar kvarc kvaron kvart kvartal kvartet kvast kvazaŭ kverk kverel kvest kviet kvin kvint kvintesenc kvintet kvit kvitan kvocient
la lab labi labirint labor laborator labr lac lacer lacert laĉ lad lag lagen lagun laik lak lake lakon lakrim laks lakt lam lama lambd lament lamin lamp lampion lampir lampr lan lanc land lang langor langust lani lank lanug lap lapid lapin lapon lard laring larv las lasciv laser last lat latent later latern latifundi latin latitud latrin latuk latun laŭ laŭb laŭd laŭr laŭt lav lavang lavend lavur laz lazaret lazur lecion led leg legat legend legi legion legislat legitim legom legumin leĝ lek leksik leksikon lektor lem leming lemon lend lens lent lentug leon leopard lepor lepr lern lesb lesiv letargi leter leŭkemi leŭkocit leŭtenant lev leviatan levit lez li lian lib libel liber libertin libid libr libret libi lic licenc liĉ lid lien lift lig ligament lign ligustr lik liken likopodi likor likv likvid likvor lil lili lim limak limf limig limit limon limonad limuzin lin linĉ lind line linear lingv liniment lini link linole linotip lintel lip lipom lir lis list lit litani liter literatur liti litografi litolog litotripsi litr liturgi liut liv livid livr lo lob lobeli lobi lod lof log logaritm logik logopedi loĝ loĝi loj lojal lok lokal lokomobil lokomotiv lokust lol lom lombard lon long longitud lonicer lontan lor lorgn lorn lot loteri lotos loz lozanĝ lu lubrik lucern lucifer lud lue luf lugubr luk lukan lukr luks lukt lul lumb lumen lumin lumpen lun lunatik lunĉ lund lup lupen lupin lupol lur lustr lut lutr lux
mac macer maĉ mad madon madrigal magaz magazin magi magian magist magistr magistrat magm magnat magnezi magnet magnetofon magnifik magnoli magr maĝong mahagon maharaj mahomet maj majest majolik majonez major majoritat majstr majuskul mak makadam makak makaroni makedon maki makiavel makler makr makro maksim maksimum makul mal malagrabl malaki malari malbon maldekstr maledik malfacil malfru malgrand malica maljun malklar mallong mallum malnov malpermes malpli malproksim malpur malrapid malriĉ malsan malsat malsuper malsupren malt malv mam mama mamb mameluk mamut man mana manaĝer manakin manat manc mand mandarin mandat mandolin mandragor mandril manek maneĝ manen mang mangan mangl mango mangust mani maniok manipul mank manken manometr manovr mansard mant mantel manti mantil manua manual manufaktur manum manuskript map mar marabu marasm maraton marc marĉ marĉand mard margarin marĝen mari marin marionet marital maritim marjoran mark markiz markot marmelad marmit marmor marmot marn marok maron mars marŝ marŝal mart martel martir marzipan mas masakr masaĝ masiv mask maskot mason mast mastik mastodont masturb maŝ maŝin mat matador mate matematik materi material matern matine matin matr matrac matric matron matur maŭr maŭzole mazurk me meandr mebl meĉ med medal medalion medi medial median mediaci medicin medikament medit mediokr mediterane medol meduz mefit megafon megalit megaloman megan megavat meger mejl mekanik mekanism meksik mel melankoli melas meleagr melis melk melo melod melodi melodram melon melope mem membran memor men menad menaĝ menaĝeri mend mendik menhir mening meningit menisk menopaŭz mens mensog menstru ment mental mentol mentor menu menuet mer merd merg meridian mering merin merist merit merk merkat merkur merl merlan merlot mes mesaĝ mesi meskin mesp mestiz meŝ met metabol metafizik metafor metal metalurgi metamorfoz metan metastaz metatez metempsikoz meteor meteorit meteorolog meter meti metikul metil metonim metod metodist metr metrik metropol metronom meŭ mevo mez mezanin mezur mi mia miasm miaŭ micel mid midi miel mien migdal migr mik mikad mikologi mikr mikrob mikrof mikrofilm mikrofon mikrometr mikroskop miks mikstur mil milan mile miliard milic miligram mililitr milimetr milion milit miliu milo milv mim mimik mimoz min minac minare mineral minerva ming miniatur minim minimum mini minist ministeri mink minor minoritat minotaur minsk mint minus minuskul minut miop miozot mir mirabel mirak mirakl miri miriad mirik mirmidon mirrh mirt mis misal miscel miser misi misil miskompren mist mistern mistif mistik mistral miŝ mit miting mitologi mitr mitul miz mizer mizerikord mnemonik moa mob mobil mobiliz moc mod modal model moder modern modest modif modul modus mofet mogul mohair moj mok moka mol mola molar moldav molekul molest molibden molusk mom moment mon monaĥ monak monark monastir mond monet mongol monism monit monitor monokl monokrom monolog monomani monopol monoteism monoton monstr mont montar montr monument mop mor moral moratori morb mord moren morfin morfologi morgaŭ moribund mormon morn moroz mors mort mortar moru morus mos mosk moske moskit moskv most moŝt mot motel motif motiv motor motr mov mozaik mu mucilag muel muf mufl mufti mug muj muk mul mulat muld mulin mult multekost multiplik mumi mun mund munici municip munt mur murd muren murmur murr mus mused musk muskat musked muskel musket muskol muslin muson mustard mustel muŝ mut mutaci mutil mutual muz muze muzik
na nab nabab naci nadir naft naftalin nag najad najbar najl najtingal nakr nam nan nap napalm napoleon nar narcis nard narko narkotik narval nas nask nasturci nat nataci natal natr natur naŭ naŭt naŭz nav navig naz nazal nazo ne nebul neces necro ned nef nefrit neg negaci negativ neglig negoc negr neĝ nek nektar nekrolog nekropol nelumb nemesis nen nenia nenial neniam nenie neniel nenies nenio neniom neniu neo neofit neologism neon neoplazm neper nepot nep neptun nerd nereid nerv nervur nest net neŭr neŭralgi neŭrasteni neŭrolog neŭron neŭroz neŭtr neŭtral neŭtron nev nevus ni nia niĉ nid niel nigr nihili nik nikel nikotin nil nimb nimf nin ninj niobi nip nirvan nit nitr nitrat nitroglicerin nitrogen nivel niz no nob nobel nobl noc noci nod nodul noel noir nok nokturn nol nom nomad noman nomb nombr nombro nomenklatur nomin nominativ non nonchalant nop nor nord norm normal normand norveg nos nostalg not notari notic notif nov noval novec novel november novic nu nuanc nub nubil nud nudel nugat nuk nukle nul num numer numismatik nun nunci nur nut nutr
oaz obea obe obelisk obes objekt oblat oblig oblikv obol obo observ obs obsidian obstakl obstin obstrukc obten obus ocean ocel oĉj od odalisk odeon odi odor ofend ofer ofert ofic oficial ofici oficin ofset oft ogiv ogr oh ohm oho oj ok okaz okcident oker oki okr oksid oksigen oksimoron okt oktav oktobr oktaedr okul okult okup okzal ol ole oleandr olf oligark oligocen olimp oliv om omag omaĝ ombr ombrel ombudsm omeg oment omelet omen omin omnibus omnivor on onagr ond oner ongl oni oniks onkl onomatope ontologi oolit op opal opak opalesk oper operaci operet opi opini opo opone opon oportun opozici opres opt optativ optik optim optimism optimum opulenc opunci or orakol oranĝ orangutan orator orb orbit orc orĉ ord orden ordin ordinar ordon ordovici ore oread orel orf orfe org organ organik organiz orgasm orgi orient orific origam origin orik oriol orion ork orkestr orkide orl orn ornam ornitologi orografi ort ortodoks ortografi ortopedi orum os osced oscil osir osm osmi osmoz osp ost osteopati ostr ostro ot otit otoman oval ovar ovaci ovipara ovul ozon
pac paca pacient pacifism paĉj pad padel padok paf pag pagan paĝ paĝi pajl pak pakaĵ paket pakt pal palac paladi palankin palat palatin palaver pale palet paleontologi paleolitik paleozoik palfren pali paliativ palimpsest palinod palis palisandr palm palom palp palpebr palpit palt pamflet pamp pampelmus pan panace panam panc pancer pand pandekt pandemi pandor panegir panel panik panj pankreas panopl panoram pans pantal panteism panteon panter pantof pantomim pap papag papav paper papi papil papili papirus paprik par parabol paracel parad paradigm paradiz paradoks parafin paragraf paraguaj paraklet paralaks paralel paraliz paramedik parametr paran paranoj paraplu parapsikologi parazit parcel pard pardon parent parentez parenc parf parfum pari pariet pariz park parker parket parkinson parlament parmezan parnas parod paroĥ parok paroksism parol paronim parotid paroxism part parter parti particip particul partikul partit partitur partner paru parvenu pas pasaĝer pasament paser pasi pasiv pask pasment pasport past pastel pastet pasteŭriz pastil pastinak pastor paŝ paŝa paŝt pat patat pate patel patent pater patetik patin pato patogen patologi patos patri patriark patricio patrimoni patriot patrol patron patroz paŭl paŭp paŭs paŭt paŭz pav pavan pavian pavilon pavim paz pean pec peĉ ped pedag pedagog pedal pedant pederast pediatr pedikur pedometr pedunkl peg pegas pejzaĝ pek pekin pekl pekt pektin pel pelag pelerin pelikan pelmel pelt pelv pen penat penc pend pendol penetr penicilin peninsul penis penitenc penk pens pensi pension pent pentagram pentametr pentateŭk pentekost pentr peon pep pepsin pept per perambulator perc percepc perch perd perdi perdrik pere peregr perfekt perfid perfor pergamen peri perianth periferi perifraz perige periheli perikard perimetr period peripeti periskop peristalt peristil peritone perjur perk perkal perkolat perkut perl perm permanent permeabl permes permut peron peroksid peroraci perpendikl perpetu perpleks persekut persian persik persist person perspektiv perspikac persuad pert perturb peru peruk pervers pes pesimism pest pet petal petard petici petol petr petrol petrosel petul petuni pez pi pian piatr piaz pic pice pidgin pie pied pier piet pif pig pige pigme pigment pigr pijam pik piked piket pikl piknik pikr pil pilastr pilgrim pilk pilol pilon pilor pilot piment pimp pin pinakl pinc pinĉ pind ping pingpong pingven pinj pion pionir pip pipi pipr pir piramid pirat pirene piret piri pirit pirog piromani piroteknik pis pist piŝt pistaci pistil pistol pit pitag piton piŭ piv pivot piza piz pize pizo plac placeb placent placid plaĉ plad plafon plag plagi plaid plaj plak plan planed planimetri plank plankt planŝ plant plantag plantar plas plasm plast plastik plat platan plate platen platform platin platitud platon plaŭd plazm pleb plebiscit pled pleg plej plekt plen plenipotent pleonasm plesiosaur plet pleŭr pleŭrit plezur pli plik plint plis plonĝ plor plot plug plum plumb plumer plung plur plus pluŝ plut plutokrati pluton pluvi pluv pneŭ pneŭmatik pneŭmoni po poa poĉ pod podagr podi poem poent poet poezi pogrom pojn pok pokal poker pol polar pold pole polemik polen poli poliant polic poliedr polifoni poligam poliglot poligon polimer polinom polip polis polisemi politeism politeknik politik polk polo polon polonez polp poltr polu polus polv pom pomad pomer pomp pompon pon ponard ponĉ pond poner pong ponj pont pontifik ponton pop poplin popol popular por porcelan porci pord pore porfir pori pornografi poro port portal portativ porter portik portret portug poz poza pozici pozitiv pozitroni poŝ poŝt pot potas potat potenc potent potok potpur potuk poŭp pov poz praa prag pragmat prakrit praktik pram pran prang prat prav pre preambul prebend precedenc precept preciz pred predik predikat pref prefekt prefer prefig prefix preg preĝ prehistor prejudic prelat prelimin prelud prem premi premis pren prenis prepar prepozici prerogativ pres presbiter preskrib preskaŭ prest prestiĝ pretekst pretend preter preterit pretor prev preval prevent previ prezent prezid prezidant prezump pri priap prik prikl prim prima primadon primar primat primitiv primol primord primula princ princip print printemp prior prip priz prizon pro prob probabil problem proced procedur procent proces procesi procesor procion prod prodig prodigi produkt profan profesi profesor profet profil profilaks profit proflig profund prognoz program progres prohibi projekt proklam proklit prokonsul prokrast prokre proksim proktolog prokur prol prolegomen proletari prolog prolong promen promes promis promoci promontor prompt promulga pronom prononc propag propagand propan propedevtik propel proper propet propin propici proporci propon propr propriet proskrib prospekt prosper prost prostata prostitu protagon prote protein protekt protektorat protes protest protez protist proto protokol proton protoplazm prototip protrud protuber pruv prov provinc proviz provok proz prozelit prozod prud prudent prujn prun prunel prus pruv psalm pseŭd psiko psikologi psikiatri psitak psoriaz ptoz pub puber publik publiki puc pud pudel puding pudor puer puf pug pugn puk pul pulc puli pulk pulman pulm pulover pulp puls pult pulv pum pumik pump pun punĉ pund pung punk punkt punktual punt pup pupa pupitr pupil pur pure purg purgatori puritan purpur pus pustul puŝ put putat putor putr puzl
rab rabarb rabat raben rabi rabot rac raci racia rad radar radik radikal radio radiograf radiologi radius raf rafin raft rag ragu raid raj rajd rajt rak raket rakit rakont rakun ral ram ramad ramb ramif ramn ramp ran ranĉ rand random randevu rang rangk rank rankor ranunkul rap rapid rapir rapo raport rapsod rapt rar ras rasp rast rastr rat ratifik rati raŭk raŭp rav ravag raven raviol raz razi re reag reakci real realm realpolitik reanim reb rebel rebus rec reced recens recent recep recept reces recit red redakt redempt redingot redoks redukt reduplik redut ref refer referend referenc reflek refleks refluks reform refrakt refren refriger refuĝ refut reg regal regat regener regent regim regiment region registr regn regred regres regul rehabili reĝ reĝim reĝisor rej reĵet rek rekapitul reking reklam reklek rekognosk rekomend rekompenc rekompon rekonsider rekonstitu rekonstru rekord rekrut rekt rektifik rektilin rektor rekviem rel relat relativ relaks releg relev relief religi relikv rem reman remark rembur remed rememor remiz remont remork rempar ren renask rend rendezvu renegat renesanc renkont rent renunc renvers reo reostat rep repar reparaci repart repatri repek repel repent reperkut repertuar repet replik report repoz reprezent repres reprimi repris reproĉ reprodukt reptil republik repugn reputaci requi res resend reserv residu resign reskript respekt respir respond rest restaur restitu restrikc result resum resurekt ret retard reten retikul retin retir retor retorik retors retort retrakt retro retroced retrograd retrospektiv retuŝ reŭm reŭmatism rev revanĉ revel revelaci revend reven revenci rever reverenc revers revid revizi revok revol revolt revoluci revolv revu rez rezervor rezid rezidu rezign rezin rezist rezoluc rezon rezum ri rib ribel ricin riĉ rid ridikl rif rifuĝ rift rig rigid rigl rigor rik rikan rikolt rikochet riks rilat rim rimark rimed rimen rimors rin rino rinocer rio rip ripar ripel ripet ripoz riproĉ ris risk rism risort rit ritem ritm ritu ritual riv rival river riz ro rob robin robot robust roc rod rododendr rog rogaci rok roket rokok rol rom roman romanc romb rome romi romp ron rond rondo ronk ror ros rosmar rosmarin rost rostr rot rotaci rotang rotor rotul rotund rov roz rozari rozo rozmarin ru rub ruband rubeol rubi rubid rubik rubl rubrik ruĉ rud rudiment ruf rug rugbe ruĝ ruin ruk rukt rul rum ruman rumb rumen rumin rumor rump run rund rung rup rupi rupt rur rus rust rut ruten rutil rutin ruz
sabat sabl sabor sabot sabr sad sadism saf safir safran sag sagac sago saĝ sak sakr sakrament sakrilegi sakristi sakrum saks saksofon sal salad salam salamandr salamoni salar sald salep salicil salik salin saliv salm salmon salon salpetr sals salt salut salv salvad salvi sam samarit samb samovar samuraj san sanatori sand sandal sandarak sandviĉ sang sangvin sanit sanskrit sant santal santolin sap sapo sapr saprofit sar saraband saracen sarcin sardin sardonik sargas sark sarkasm sarkofag sarmat sarong sas sat satan satelit saten satir satisfakc satrap satur saturn saŭc saŭn saŭr saŭrur sav savan savon saz sbir scen scepsis skeptik sceter sci scienc sciur se seb sec secesi sed sediment seduc sef seg segment segreg segv seĝ sej sejm sek sekal sekant sekc sekci sekig sekl seko sekrec sekret sekretari seks sekst sekt sektor sekul sekund sekur sekv sel selen seleni self selin sem semantik semaphor semestr semi semin seminar semiologi semiotik semit semol sen senat send seng senil senior senk senor sens sensaci sensibl sensitiv sensor sensual sent sentenc sentiment sentinel sep separ sepi sept september septet septik septim septum sepult sequoia ser seraf serajl serb seren serenad serf serg serĝent seri seric seriograf serioz serm sermon serpent serpo serum serv serva serval serviet servil servis servitud ses sesam sesi sestet set seŭd sev sever sevici sez sezon sfer sfinks sfinkter si sia siam siber sibil sicil sid sider sidr sieĝ sif sifil sifon sig sigel sigl sigm sign signal signat signatur signif sik sikal sikl sikomor sil silab silen silenc silf silhuet silik silici silikoz siling silk silogism silur silv silvestr sim simbi simbioz simbol simetri simfoni simi simil simoni simpati simptom simpozio simul simult sin sinagog sinaps sinat sindikat sindrom sinek sinekdoĥ sinekur sing singl singult sinister sink sinkop sinkret sinkron sinod sinonim sinops sintaks sintez sinu sinus sion sip sipaj sir siren siri sirok sirop sirup sis sism sismograf sist sistem sistr sit situ situaci situl siv siz skab skabi skad skafandr skal skalp skam skandal skandinav skand skans skap skapol skar skarab skarat skarf skarl skarlat skarp skat skatol skatologi skaz sked skel skelet skem skeptik sker sket ski skif skil skim skin skip skir skism skist skiz sklav skleroz skod skof skok skol skold skoli skolioz skolopendr skombr skon skop skopolamin skor skorbut skori skorpi skorpion skort skot skotism skov skrab skram skrap skrib skrin skript skroful skrot skrub skrupul skrutin sku skual skulpt skum skun skung skur skuril skurĝ skut skvadr skvadron skval skvam slalom slam slang slap slav sled slib slif slik slim sling slip slit slob slog slogan sloj slop slot sloz slub slug slum slup slur sluz smaragd smekt smeraldo smil smirg smit smok smog smol smor snif snip snob snor snuf so sobr soci social socialism societ sociologi sod sodi sodom sof sofa sofism sofist soft sog soif soj sojl sok sokl sokrat sol sola solan solar sold soldat sole solecism solemn solen solenoid solfeĝ solid solidar solidung soliloq solipsism solist solitar solivag solo solstic solubl solut solv som somat sombr somer somn somnambul somnol son sonat sond sonet song sonor sop sopir sopor sopran sor sorb sord sorg sorit sorok soror sorp sort sortiment sorv sos sot soter sovet sovin soz spac spad spageti spak spal spali spam span spang spar sparg spark spars spart spasm spat spatel spec speci special speciem specifik specimen sped spegul spek spektr spekul spel speleologi spencer spend sper sperm spert spev spic spid spik spiker spil spin spinac spinal spindl spinet spion spir spiral spire spirit spiritual spiroket spis spit spiz splaj splen splend splin splint split spodium spojl spok spol spond sponde spong spontane spor sporadik sport spot spoz sprit sproc spron spru sprut spul spum spur sput sputnik stab stabil stabl stac staci stad stadi stadion staf stafet stafilocok stag stagn staj stak stakit stal stalagmit stalaktit stalin stalon stam stamen stamp stan stand standard stang stank stann stanz stap staped stapl star stark start stat stater statik stativ statu statuar statur status statut staŭd steb stef steg stegn steker stel stell stem sten stenografi stentor step ster stere stereofon stereograf stereoskop stereotip steril sterling stern sterol stertor stetoskop stev steward stib stigm stik stil stilet stilist stim stimul sting stip stipend stipul stir stiv stiz sto stoik stok stol stom stomak stomat stomatit ston stop stor storn stos stov strab strad straf strag stram strand strang strangol strap strat strategi stratigraf stratosfer strav streb streĉ strek strel strem strep streptokok stres stri strib strid strig strigl strik striknin strikt string strip striz strof strok strom stronc strop stroz strukt struktur strum strunt strut strychnin stub stuc stud student studi stuf stuk stul stult stum stump stun stup stupa stuper stupid stupor stur sturm sturn stut su suav sub subaltern subit subjek subjektiv sublim sublimin submarin submerg submis subordin suborn subret subsid subsidi subsist substanc substantiv substitu substrat subterfugi subtil subtrah suburb subvenc subvers subvert suc suĉ sud sudor suet suf sufer sufi sufiĉ sufiks sufl sufok sufrag sufraget sufuz sug sugest suicid suj suk sukc sukced sukcen sukces sukin sukl sukub sukul sukur sul sulf sulfat sulfid sulfur sulk sult sultan sum sumak sumar sumatr sumb sumer sump sun sund sung sunit sup super superb superflua superlativ superstic superstiĉ superviz supin supl suple supleant suplement suplik supoz supr suprem supres sur surd surf surfac surg suri surimpon surk surl surmet surmont surnom surpas surplic surpriz surr sursum surtax surtut surv surviz sus sused suspekt suspend suspir susten susur sut sutan suter sutr sutur suven suveren suzeren svab svag svam svan svar svas svastika svat sveb sved svel sven sving svis
ŝa ŝablon ŝaf ŝaft ŝagr ŝaĥ ŝajl ŝajn ŝak ŝakal ŝakl ŝakt ŝal ŝalm ŝalop ŝalot ŝalt ŝam ŝaman ŝamp ŝampanj ŝampu ŝanc ŝancel ŝanĝ ŝankr ŝant ŝap ŝar ŝarg ŝarĝ ŝark ŝarlatan ŝarp ŝat ŝaŭm ŝav ŝed ŝejk ŝekel ŝel ŝelak ŝelf ŝelk ŝer ŝerbet ŝerc ŝerif ŝerpa ŝerz ŝev ŝevron ŝi ŝia ŝib ŝiboleth ŝid ŝif ŝifon ŝifr ŝift ŝik ŝikan ŝikori ŝild ŝiling ŝim ŝimel ŝimpanz ŝin ŝind ŝing ŝink ŝint ŝip ŝir ŝirk ŝirm ŝirt ŝit ŝiv ŝiz ŝlag ŝlam ŝlap ŝlaŭĥ ŝlem ŝlen ŝlep ŝlic ŝlif ŝlik ŝlim ŝling ŝlip ŝlit ŝlos ŝlov ŝlu ŝluk ŝlup ŝmac ŝmalk ŝmar ŝmaŭs ŝmel ŝmer ŝmink ŝmir ŝmisi ŝmok ŝmol ŝmor ŝmuc ŝmugl ŝmur ŝnab ŝnap ŝnaps ŝnar ŝne ŝnek ŝnel ŝnicel ŝnip ŝnit ŝnob ŝnor ŝnork ŝnub ŝnuf ŝnur ŝo ŝofor ŝog ŝogun ŝok ŝol ŝon ŝop ŝor ŝort ŝos ŝose ŝot ŝov ŝovel ŝovin ŝp ŝpak ŝpal ŝpan ŝpar ŝpat ŝpec ŝpek ŝpel ŝper ŝpic ŝpik ŝpil ŝpin ŝpir ŝpit ŝpiz ŝplint ŝplit ŝpol ŝpon ŝpor ŝprac ŝpraj ŝpranc ŝprat ŝprec ŝpruc ŝpruĉ ŝprun ŝpul ŝpund ŝpur ŝrab ŝraf ŝram ŝrank ŝrap ŝrapnel ŝraŭb ŝred ŝrek ŝrem ŝrenk ŝrep ŝret ŝric ŝrif ŝrik ŝrim ŝrimp ŝrin ŝrink ŝrit ŝrob ŝrok ŝrom ŝrot ŝrub ŝruk ŝrump ŝrup ŝrut ŝtab ŝtaf ŝtafet ŝtag ŝtal ŝtam ŝtamp ŝtan ŝtand ŝtang ŝtank ŝtap ŝtar ŝtat ŝtaŭb ŝtaŭd ŝteb ŝtef ŝteg ŝtejn ŝtek ŝtel ŝtem ŝten ŝtep ŝter ŝtern ŝtet ŝtib ŝtic ŝtif ŝtift ŝtik ŝtil ŝtim ŝtin ŝtip ŝtir ŝtiv ŝtof ŝtok ŝtol ŝtom ŝton ŝtop ŝtor ŝtorm ŝtos ŝtot ŝtov ŝtrab ŝtraf ŝtraj ŝtrajk ŝtram ŝtrand ŝtrang ŝtrap ŝtras ŝtrat ŝtraŭs ŝtreb ŝtreĉ ŝtrej ŝtrejf ŝtrek ŝtrem ŝtreng ŝtrep ŝtres ŝtric ŝtrid ŝtrif ŝtrig ŝtrik ŝtrim ŝtrin ŝtrip ŝtrit ŝtrob ŝtrof ŝtrok ŝtrom ŝtrop ŝtrot ŝtrub ŝtrud ŝtrudel ŝtruf ŝtruk ŝtrum ŝtrump ŝtrun ŝtrup ŝtrut ŝtub ŝtuc ŝtud ŝtuf ŝtuk ŝtul ŝtum ŝtump ŝtun ŝtup ŝtur ŝturm ŝtut ŝu ŝub ŝuc ŝud ŝuf ŝug ŝuh ŝuj ŝuk ŝul ŝuld ŝult ŝultr ŝum ŝun ŝund ŝunt ŝup ŝur ŝurf ŝurk ŝurt ŝus ŝut ŝuv ŝuz ŝvab ŝvad ŝvaf ŝvag ŝvaj ŝvak ŝval ŝvam ŝvan ŝvar ŝvas ŝvat ŝveb ŝved ŝvel ŝven ŝver ŝves ŝvet ŝvib ŝvic ŝvid ŝvif ŝvig ŝvik ŝvil ŝvim ŝvin ŝvind ŝving ŝvip ŝvir ŝvit ŝviz ŝvol ŝvor ŝvub ŝvug ŝvul ŝvung
tab tabak taban tabel tabernakl tabl tablo tabloids tabu tabul taburet tac taĉ taĉment tad taft tag tahit tai taj tajd tajfun tajg tajl tajlor tajm tajp tajs tak takel taks taksi taksimetr takt taktik tal talam talant talar talent taler tali talion talisman talk talmud talon talp tam tamandua tamarin tamarind tamarisk tamb tambur tamburin tamen tami tamp tampon tan tanagr tandem tang tangenc tango tank tann tantal tantr tao tap tapet tapi tapiok tapir tapis tapo tar tarant tarantel tarantul tard tare tarif tarn taro tarok tarp tars tart tartan tartar tarter tartuf tas task tast tat tatar tatu taŭg taŭr taŭtologi tav tavol tavern tax taz te team teatr teb ted teg tegment tegol teh tein teism tej tek tekel tekl teknika teknik teknokrati teknologi teks tekst tekstil teksturo tel tele teleferik telefon telegraf telegram telek telekomunik telemetr teleologi telepati teleskop televid televiz telomer telur tem temb temer temp temper temperament temperatur tempel tempest templ tempo tempor ten tenac tenajl tend tendenc tendin tendo tendr tenebr tener tenis tenor tens tension tent tenu teo teodice teodolit teogoni teokrati teolog teologi teorem teori teosofi tep tepl ter terapi teras teratologi terb terbi terc tercerol terebint tered teren terez terf teri terier terig terin terit teritori terk terkap term termal termidor termin terminal terminologi termit termo termodinamik termometr termos termostat tern tero teror ters tert terci tes tesel tesor test testace testament testik testimoni testud tet tetan teti tetr tetrad tetraedr tetralogi tetrametr tetrarĥ tetras teŭt teŭton tez tezaŭr ti tia tial tiam tiar tib tibi tic tid tie tiel ties tif tifa tifoid tifon tifr tifus tig tigr tik tiket tiki tikl tiktak til tild tili tilp tim timb timbal timber timbr timian timid timon timpan timus tin tinam tinc tind tine ting tinkt tinktur tinp tint tinus tio tiom tion tip tipi tipograf tiptop tir tirad tiran tirk tirp tirt tis tisan tisu tit titan titel titil titl titol titr tiu tiz tizan tmel to tobogan toc tod tof toga tog toĥ toir tok tokat tokel toker toks toksik toksin tol toled toler tolk toll tolm tolu tom tomahok tomat tomb tombal tombl tombol tomen tomi tomograf ton tonal tond tonder tong tonik tonk tonometr tons tonsil tonsur tont tonus top topaz topi topik topograf topologi tor torak torb tord toreador torent torf tori torid tork torm torn tornad torned tornistr toro torp torped torpor tors torsi tort tortikol tortil tortur torv tos tost tot total totem toti touc tour tov tox toz tra trab trabant trac trad tradici traduk traf trafik trag tragakant tragedi tragi trah traj trajekt trajektor trajn trajt trak trake trako trakt traktat traktor tral tram tramb tramp trampolin tran tranc tranĉ trankvil trans transakc transc transced transcend transfigur transform transfuz transgres transir transit translaci transliter translok transmigr transmis transmit transmogr transpar transpir transplant transpon transport transsubstanc transvers trap trapez traper trapist tras trat trau traŭb traŭm trav travel travers travesti traz tre treb trec tref treg trej trejn trek trel trem trembl tremol tren trend trenk trep trepan trepid tres tresor tret trez trezor tri triad triak trial triangul trias triatlon trib tribad tribl tribometr tribon tribu tribunal tribun tribus tric tricepc tricikl trid trident triduum triedr trieni trif trifoli trig trigam trigem triglif trigonometri triĥin trik trikin trikl triklor triko trikolor trikot triktrak tril trilabi trilateral trili trilijon trilion trilobit trilog trim trimaran trimestr trimetr trin trinit trinitr trink trio triod triol triolet triomf trip tripart tripl triplik tripod tripsin triptik trir trirem tris trisek triskel trism trist triti triton tritur triumf triumvir triz trivial tro trob troc trofe trog troglodit troj trok troke troklear trol troli tromb trombin trombon tromboz tromp tron tronĉ tronk trop tropar tropik tropism tropologi tros trot trotuar trov tru trub trubadur truc trud truf trug truk trul trum trump trun trunk trup trus trust trut truv tu tub tuba tuber tuberkul tuberkuloz tubo tubul tuc tuĉ tud tuf tug tuj tuk tukan tul tulio tulip tuluz tum tumb tumef tumor tumult tun tundr tunel tung tungsten tunik tup tupai tupe tur turak turb turban turbin turbolent turd turf turg turism turist turk turkis turkmen turkois turl turm turment turn turne turnik turnir turnus turp turt tus tusam tuŝ tut tutel tutor tuz tvid tvist
u uaz ubikv ud udmurt uf ufo ugand ugl ugr uh uhl uj uk ukrain ukulel ul ulan ulc ulcer ulema ulex uli ulm ulna ulo ultr ultra ultramar ultramontan ultraruĝ ultrason ultraviol ulul um umbel umber umbilik umbr umlaŭt ump un unan unanim unc unci und undul ung ungl unguent uni unia uniat unifik uniform unik unilat union unipol unison unit unitari unival univars univers universitat univok unu unua unue unuform unuig unuj unukorn unuop unuperson unura unuvoc up upas upup ur urag uragan ural uran urani uranografi urat urb urban urbi urd urdi ure uremi uret ureter uretr urg urĝ uri urik urin urn uro urogall urolit urolog uropigi urs urt urtik urtikari uruguaj us usanc uson usp ust usurp ut uter util utopi utrikul uv uva uve uvertur uvul uz uzanc uze uzin uzukapi uzur uzurp
va vac vaccin vad vaf vafl vag vagabond vagin vagon vagr vaj vajd vak vakan vakanc vakar vakc vakcin vakil vaku vakuol vakuum val valenc valerian valet valf valg valid valiz valk valkiri valo valon valor vals valse valt valur valut valv vamp vampir van vanad vanadi vandal vanel vang vanil vanit vant vap vapor var varan varang vard vare varek vari variabl variaci variant varicel varik variol varm vars vart varv vas vasal vask vaskul vast vat vatan vate vatikan vatik vatt vau vaŭd vaŭdevill vaz vazelin ve vec ved vedet vedut veg vegan veget vegetabl vegetaci vegetar vehem vehikl vejn vek vektor vel veld velem velen veler veli velin velk vell velm velo velociped velodrom velor velt velur ven venal vend vendet vendred venec venen vener venerabl venet venezuel veng venĝ veni venial venk veno vent ventil ventilator ventr ventrikul ventrilokv ventur venu venus ver vera verand verb verbal verben verber verbig verbot verd verder verdigris verdikt verdon vere verg verĝ veri veridik verifik verism verit verk verm vermicel vermifug vermilion vermut vern vernier vernis veron veronik verr verruk vers versaci versal versatili versi versifik versikol versio verso verst vert vertebr verted vertex vertikal vertiĝ vertikil vertu veruk verv vesik vesikel vesikuli vesp vesper vespert vespertili vest vesta vestal vesti vestibl vestibul vestig vestiment veston vesuv vet veter veteran veterin vetk vetl veto vetur vex vez vezik vezir vi via viadukt viag viand viatik vib vibr vibrafon vibrator vibrion viburn vic vice vicin vici vicir vid vide video vidit vidk vidv viel vien vier vietnam vig vigil vigili vign vignet vigor vik vikar viking viko viktim viktor vikun vil vila vilag vilaĝ vilan vild vile vilf vilg vilipend vilk vill vilo vilt vim vin vina vinagr vind vindik vine vinet ving vink vinkl vino vinol vint vintr viol violac viole violenc violet violin violon violonĉel vip viper vir virag vire vireo virg virga virgil virgin viril virion viro virolog virt virtual virtuo virtuoz virul virus vis visc viscer visk viski viskoz vismut vison vist visu visual vit vita vital vitamin vitel viti vitikultur vitr vitral vitre vitriol vitrum viv viva vivac vivald vivari viver vivifik vivipar vivisekci viz viza vizaĝ vizi vizier vizir vizit vizon vizor vizo vja vla vlag vlam vlan vlas vlad vlek vler vlet vli vlik vlin vlo vlob vlok vlor vlos vlot vlu vna vne vni vno vnu vo vob voc vocal voĉ vod vodevil vodk vog voj vojaĝ vojevod vok vokal vokaliz vokativ voko vol vola volan volant volatil volb vole volej volf volframi volga volit volk volkan volker voll volo volon volont volp vols volt voltag volter voltiĝ volubl volum volumin volumo volunt volup volupt volut volv vom vomer vomit vop vor vorac vort vortic vos vot votiv vov voz vrab vrac vrag vrak vran vrap vras vrat vraz vreb vred vrek vrel vren vres vret vri vrik vril vrim vrin vrip vris vrit vro vrob vrok vrol vrom vron vrop vros vrot vru vruk vrum vrun vrup vrus vrut vu vud vudu vug vuk vul vulg vulgar vulk vulkan vuln vulp vult vultur vulv vund vup vur vus vut vuz
z zaf zafir zag zak zal zam zamb zambi zan zand zang zanib zanzib zap zar zarzuel zat zav zaz zeb zebr zebu zed zef zefir zeg zek zel zelot zem zemstv zen zenit zeolit zep zepel zepelin zer zero zest zet zeugm zeŭs zib zibel zibet zic zid zif zig zigom zigot zigurat zigz zigzak zik zil zim zimb zimbabv zimolog zin zinc zing zingibr zink zinni zion zip zir zirkon zirkoni zit ziter ziv ziz zizan zo zodiak zof zok zol zom zombi zon zona zonul zoo zoofit zoografi zoolit zoolog zoologi zoom zoomorf zoospor zooteknik zootomi zor zoroastr zost zoster zu zuav zub zuc zud zuf zug zuk zul zulu zum zun zup zur zurik zus zut zuz zvag zvel zven zver zvib zvic zvik zvil zvin zvir zviz zvol zvon zvor zvub zvug zvul zvung
`;

export const CORE_ROOTS = new Set(
  CORE_ROOTS_RAW.trim().split(/\s+/).filter((r) => r.length >= 2),
);

// Short closed-class / correlative stems that must never form nonsense compounds like "korekt+ia"
const NON_COMPOUND_ROOTS = new Set([
  'ia', 'ie', 'io', 'iu', 'ial', 'iam', 'iel', 'ies', 'iom',
  'ki', 'ti', 'mi', 'vi', 'li', 'ŝi', 'ĝi', 'ni', 'si', 'ri', 'ci',
  'la', 'de', 'da', 'al', 'el', 'en', 'ne', 'se', 'ke', 'do', 'po', 'ja', 'je', 'ju',
  'nu', 'ho', 'ha', 'he', 'fi', 've', 'ĉe', 'ĉi', 'ĉu', 'aŭ', 'ol', 'kaj', 'sed',
]);

/**
 * Checks whether a lowercased Esperanto stem (after stripping grammatical ending)
 * can be decomposed into valid prefixes + root + suffixes (or a 2-root compound).
 */
function isValidStem(stem: string, depth = 0, allowClosed = true): boolean {
  if (stem.length < 2) return false;
  if (MODERN_REVO_ROOTS.has(stem)) return true;
  if ((CORE_ROOTS.has(stem) || EXTRA_ROOTS.has(stem)) && (allowClosed || !NON_COMPOUND_ROOTS.has(stem))) return true;
  if (allowClosed && CLOSED_WORDS.has(stem)) return true;
  if (depth > 4) return false;

  // Try stripping one suffix
  for (const suf of SUFFIXES) {
    if (stem.length > suf.length + 1 && stem.endsWith(suf)) {
      const base = stem.slice(0, -suf.length);
      if (isValidStem(base, depth + 1, allowClosed)) return true;
    }
  }

  // Try stripping one prefix
  for (const pre of PREFIXES) {
    if (stem.length > pre.length + 1 && stem.startsWith(pre)) {
      const rest = stem.slice(pre.length);
      if (isValidStem(rest, depth + 1, false)) return true;
    }
  }

  // Try 2-root compound (each half >= 3 chars, no correlative/particle fragments)
  if (depth <= 1 && stem.length >= 6) {
    for (let i = 3; i <= stem.length - 3; i++) {
      const left = stem.slice(0, i);
      const right = stem.slice(i);
      if (isValidStem(left, depth + 2, false)) {
        if (isValidStem(right, depth + 2, false)) return true;
        if (
          right.length >= 4 &&
          (right[0] === 'o' || right[0] === 'a' || right[0] === 'e') &&
          isValidStem(right.slice(1), depth + 2, false)
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

const NON_EO_LETTER_RE = /[qwyx]/i;
const ONLY_EO_LETTERS_RE = /^[a-zĉĝĥĵŝŭ]+$/i;
const BLOCKED_FALSE_COMPOUNDS = new Set([
  'mistapas', 'mistapis', 'mistapos', 'mistapi', 'mistapus',
  'ambaŭj', 'ambaŭn', 'kelkajfoje', 'lingvoĵo', 'komencigi',
]);

/**
 * Returns true if `word` is a valid Esperanto word (closed-class, morphologically
 * valid, user dictionary, or safely ignored token such as proper noun / acronym).
 */
export function isValidEsperantoWord(
  word: string,
  userDictionary?: Set<string>,
  isSentenceStart = false,
): boolean {
  if (!word || word.length <= 1) return true;
  // Skip ALL-CAPS acronyms (e.g. UEA, TEJO, ESF, NASA)
  if (word.length >= 2 && word === word.toUpperCase() && word !== word.toLowerCase()) {
    return true;
  }

  const lower = word.toLowerCase();
  if (userDictionary?.has(lower)) return true;
  if (BLOCKED_FALSE_COMPOUNDS.has(lower)) return false;
  if (CLOSED_WORDS.has(lower) || FREQ_LEXICON.has(lower) || EXTRA_EXACT_WORDS.has(lower)) return true;

  // Skip likely proper nouns mid-sentence (capitalized, not at sentence start)
  if (!isSentenceStart && word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase()) {
    return true;
  }

  if (!ONLY_EO_LETTERS_RE.test(lower) || NON_EO_LETTER_RE.test(lower)) {
    return false;
  }

  // Elided poetic/apostrophe noun or article (l', un', kor') — handled outside if needed
  // Strip valid grammatical ending and check stem
  for (const end of ENDINGS) {
    if (lower.length > end.length + 1 && lower.endsWith(end)) {
      const stem = lower.slice(0, -end.length);
      if (isValidStem(stem)) return true;
    }
  }

  return false;
}

// Esperanto diacritic confusion pairs
const DIACRITIC_SUBS: Record<string, string> = {
  c: 'ĉ', g: 'ĝ', h: 'ĥ', j: 'ĵ', s: 'ŝ', u: 'ŭ',
  ĉ: 'c', ĝ: 'g', ĥ: 'h', ĵ: 'j', ŝ: 's', ŭ: 'u',
};

// QWERTY keyboard physical neighbor map (covers Esperanto base letters + common adjacent slips)
const KEYBOARD_NEIGHBORS: Record<string, string> = {
  q: 'wa', w: 'qeas', e: 'wrds', r: 'etfd', t: 'rygf', y: 'tuhg', u: 'yijh', i: 'uokj', o: 'iplk', p: 'ol',
  a: 'qwsz', s: 'wedxza', d: 'erfcxs', f: 'rtgvcd', g: 'tyhbvf', h: 'yujnbg', j: 'uikmnh', k: 'iolmj', l: 'opk',
  z: 'asx', x: 'zsdc', c: 'xdfv', v: 'cfgb', b: 'vghn', n: 'bhjm', m: 'njk',
};

function baseLetter(ch: string): string {
  switch (ch) {
    case 'ĉ': return 'c';
    case 'ĝ': return 'g';
    case 'ĥ': return 'h';
    case 'ĵ': return 'j';
    case 'ŝ': return 's';
    case 'ŭ': return 'u';
    default: return ch;
  }
}

function isKeyboardAdjacent(a: string, b: string): boolean {
  const ba = baseLetter(a);
  const bb = baseLetter(b);
  return KEYBOARD_NEIGHBORS[ba]?.includes(bb) ?? false;
}

function preserveCase(template: string, suggestion: string): string {
  if (!template) return suggestion;
  if (template === template.toUpperCase() && template !== template.toLowerCase()) {
    return suggestion.toUpperCase();
  }
  if (template[0] === template[0].toUpperCase() && template[0] !== template[0].toLowerCase()) {
    return suggestion[0].toUpperCase() + suggestion.slice(1);
  }
  return suggestion;
}

/** Collapses stuttered repeated letters (e.g. "eeeble" -> "eble", "penssas" -> "pensas"). */
function collapseStutters(word: string): string {
  return word.replace(/(.)\1+/g, '$1');
}

/**
 * Keyboard-aware weighted Damerau-Levenshtein distance between typed `a` and candidate `b`.
 *  - Diacritic swap (c<->ĉ, s<->ŝ, etc.): 0.22
 *  - Stuttered duplicate deletion (penssas -> pensas, eeeble -> eble): 0.14
 *  - Adjacent QWERTY key substitution: 0.48
 *  - Adjacent character transposition: 0.45
 *  - Standard insertion (dropped key like vols->volas, hepi->helpi): 0.68
 *  - Standard deletion: 0.85
 *  - Non-adjacent substitution: 1.05
 */
function keyboardEditDistance(a: string, b: string, maxCost: number): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 4) return maxCost + 1;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    const delCost = i > 1 && a[i - 1] === a[i - 2] ? 0.14 : 0.85;
    dp[i][0] = dp[i - 1][0] + delCost;
  }
  for (let j = 1; j <= n; j++) {
    dp[0][j] = dp[0][j - 1] + 0.68;
  }

  for (let i = 1; i <= m; i++) {
    let rowMin = Infinity;
    const ca = a[i - 1];
    const isStutter = i > 1 && ca === a[i - 2];

    for (let j = 1; j <= n; j++) {
      const cb = b[j - 1];
      let subCost = 0;
      if (ca !== cb) {
        if (DIACRITIC_SUBS[ca] === cb) subCost = 0.22;
        else if (isKeyboardAdjacent(ca, cb)) subCost = 0.48;
        else subCost = 1.05;
      }

      const delCost = isStutter ? 0.14 : 0.85;
      const insCost = 0.68;

      let val = Math.min(
        dp[i - 1][j] + delCost,
        dp[i][j - 1] + insCost,
        dp[i - 1][j - 1] + subCost,
      );

      if (i > 1 && j > 1 && ca === b[j - 2] && a[i - 2] === cb) {
        val = Math.min(val, dp[i - 2][j - 2] + 0.45);
      }

      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxCost) return maxCost + 1;
  }

  return dp[m][n];
}

export type ExpectedPos =
  | 'verb_fin'
  | 'verb_inf'
  | 'adj_ajn'
  | 'adj_aj'
  | 'adj_an'
  | 'adj_a'
  | 'noun_ojn'
  | 'noun_on'
  | 'question';

export interface SuggestionContext {
  expectedPos?: ExpectedPos;
  preferredEnding?: string;
  typoProfile?: UserTypoProfile;
}

function posBonus(candidate: string, lowerInput: string, ctx?: SuggestionContext): number {
  if (!ctx) return 0;
  let bonus = 0;
  if (ctx.preferredEnding && candidate.endsWith(ctx.preferredEnding)) {
    bonus += 0.85;
    if (candidate.startsWith(lowerInput) && lowerInput.length >= 3) {
      // Truncated stem completion (e.g. "kelk" + "ajn" -> "kelkajn")
      bonus += 0.95;
    }
  }
  switch (ctx.expectedPos) {
    case 'verb_fin':
      if (candidate.endsWith('as')) bonus += 0.68;
      else if (/(?:is|os|us)$/.test(candidate)) bonus += 0.50;
      break;
    case 'verb_inf':
      if (candidate.endsWith('i') && candidate.length >= 4) bonus += 0.65;
      break;
    case 'adj_ajn':
      if (/(?:ajn|ujn)$/.test(candidate)) bonus += 0.70;
      break;
    case 'adj_aj':
      if (/(?:aj|uj)$/.test(candidate)) bonus += 0.70;
      break;
    case 'adj_an':
      if (candidate.endsWith('an')) bonus += 0.70;
      break;
    case 'adj_a':
      if (candidate.endsWith('a')) bonus += 0.55;
      break;
    case 'question':
      if (candidate === 'ĉu') bonus += 0.95;
      break;
  }
  return bonus;
}

/**
 * Clean-slate frequency-ranked, keyboard-aware, adaptive Esperanto suggestion engine.
 * ONLY ranks real attested Esperanto words from FREQ_WORD_LIST + userDictionary
 * (never invents nonexistent compounds like "penssaso", "volso", or "ĉeeble").
 */
export function suggestCorrections(
  word: string,
  userDictionary?: Set<string>,
  maxResults = 4,
  contextOrEnding?: string | SuggestionContext,
): string[] {
  const lower = word.toLowerCase();
  const collapsed = collapseStutters(lower);
  const ctx: SuggestionContext | undefined =
    typeof contextOrEnding === 'string'
      ? { preferredEnding: contextOrEnding }
      : contextOrEnding;

  const baseMaxCost = lower.length <= 4 ? 1.55 : lower.length <= 7 ? 2.15 : 2.55;
  const scored: Array<{ word: string; score: number }> = [];

  const evaluate = (cand: string, freq: number) => {
    if (cand === lower) return;
    // Fast length pre-filter (accounting for stuttered repeats like "eeeble" and stem completions like "kelk"->"kelkajn")
    const lenDiff = Math.min(Math.abs(cand.length - lower.length), Math.abs(cand.length - collapsed.length));
    if (lenDiff > 3) return;

    const matchesExpectedEnding = Boolean(ctx?.preferredEnding && cand.endsWith(ctx.preferredEnding));
    const effectiveMaxCost = matchesExpectedEnding ? baseMaxCost + 1.25 : baseMaxCost;

    const rawDist = keyboardEditDistance(lower, cand, effectiveMaxCost);
    const colDist =
      collapsed !== lower
        ? keyboardEditDistance(collapsed, cand, effectiveMaxCost) + 0.14
        : Infinity;
    const dist = Math.min(rawDist, colDist);
    if (dist > effectiveMaxCost) return;

    // Combine edit distance - log frequency bonus - contextual POS bonus - learned personal typo bonus
    const freqBonus = Math.log10(freq + 1) * 0.24;
    const pBonus = posBonus(cand, lower, ctx);
    const userBonus = getPersonalTypoBonus(ctx?.typoProfile, lower, cand);
    const totalScore = dist - freqBonus - pBonus - userBonus;

    scored.push({ word: cand, score: totalScore });
  };

  for (let i = 0; i < FREQ_WORD_LIST.length; i++) {
    const [cand, freq] = FREQ_WORD_LIST[i];
    evaluate(cand, freq);
  }

  if (userDictionary) {
    for (const u of userDictionary) {
      if (!FREQ_LEXICON.has(u)) {
        evaluate(u, 400);
      }
    }
  }

  // Also include directly learned personal word corrections even for rare words outside FREQ_WORD_LIST
  const pairCounts = ctx?.typoProfile?.pairCounts;
  if (pairCounts) {
    const prefix = `${lower}->`;
    for (const [key, count] of Object.entries(pairCounts)) {
      if (key.startsWith(prefix)) {
        const target = key.slice(prefix.length);
        if (target && !FREQ_LEXICON.has(target) && !userDictionary?.has(target)) {
          evaluate(target, 1500 + count * 500);
        }
      }
    }
  }

  scored.sort((a, b) => a.score - b.score);

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of scored) {
    if (!seen.has(item.word)) {
      seen.add(item.word);
      unique.push(preserveCase(word, item.word));
      if (unique.length >= maxResults) break;
    }
  }

  return unique;
}
