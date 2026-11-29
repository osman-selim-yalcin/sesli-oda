'use strict';
// Yapboz hazır resim seti: Wikimedia Commons seçkin resimleri (serbest lisans; yazar ve lisans yapbozda gösterilir).
// Sunucu (games/yapboz.js) require eder, tarayıcı window.YAPBOZ_ART olarak okur. w, h: dosyanın piksel boyutu (yapboz dünyası). hd: aynı oranda yüksek çözünürlüklü sürüm; istemci önce
// küçüğü, sonra hd'yi yükler ve parçaları onunla daha keskin keser.
const YAPBOZ_ART = [
  {
    "key": "nyhavn",
    "name": "Kopenhag limanı",
    "nameEn": "Copenhagen harbour",
    "file": "nyhavn.jpg",
    "thumb": "nyhavn-k.jpg",
    "hd": "nyhavn-hd.jpg",
    "w": 2400,
    "h": 1556,
    "credit": "Moahim",
    "license": "CC BY-SA 4.0",
    "source": "https://commons.wikimedia.org/wiki/File:2018_-_Nyhavn_on_sunset.jpg"
  },
  {
    "key": "amalfi",
    "name": "Amalfi kıyısı",
    "nameEn": "Amalfi coast",
    "file": "amalfi.jpg",
    "thumb": "amalfi-k.jpg",
    "hd": "amalfi-hd.jpg",
    "w": 2400,
    "h": 1594,
    "credit": "Paolo Costa Baldi",
    "license": "CC BY 3.0",
    "source": "https://commons.wikimedia.org/wiki/File:Atrani_(Costiera_Amalfitana,_23-8-2011).jpg"
  },
  {
    "key": "koy",
    "name": "Turkuaz koy",
    "nameEn": "Turquoise cove",
    "file": "koy.jpg",
    "thumb": "koy-k.jpg",
    "hd": "koy-hd.jpg",
    "w": 2400,
    "h": 1487,
    "credit": "Diego Delso",
    "license": "CC BY-SA 4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Cala_de_la_Granadella,_J%C3%A1vea,_Espa%C3%B1a,_2014-07-01,_DD_37.JPG"
  },
  {
    "key": "japon-bahcesi",
    "name": "Japon bahçesi",
    "nameEn": "Japanese garden",
    "file": "japon-bahcesi.jpg",
    "thumb": "japon-bahcesi-k.jpg",
    "hd": "japon-bahcesi-hd.jpg",
    "w": 2400,
    "h": 1600,
    "credit": "King of Hearts",
    "license": "CC BY-SA 4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Portland_Japanese_Garden_October_2019_005.jpg"
  },
  {
    "key": "yel-degirmenleri",
    "name": "Yel değirmenleri",
    "nameEn": "Windmills",
    "file": "yel-degirmenleri.jpg",
    "thumb": "yel-degirmenleri-k.jpg",
    "hd": "yel-degirmenleri-hd.jpg",
    "w": 2400,
    "h": 1667,
    "credit": "Jebulon",
    "license": "Public domain",
    "source": "https://commons.wikimedia.org/wiki/File:Moulins_La_Mancha.jpg"
  },
  {
    "key": "bag-teraslari",
    "name": "Bağ terasları",
    "nameEn": "Vineyard terraces",
    "file": "bag-teraslari.jpg",
    "thumb": "bag-teraslari-k.jpg",
    "hd": "bag-teraslari-hd.jpg",
    "w": 2400,
    "h": 1589,
    "credit": "Taxiarchos228",
    "license": "CC BY 3.0",
    "source": "https://commons.wikimedia.org/wiki/File:Aerial_View_-_Landschaft_Markgr%C3%A4flerland1.jpg"
  },
  {
    "key": "sonbahar-koprusu",
    "name": "Sonbahar köprüsü",
    "nameEn": "Autumn bridge",
    "file": "sonbahar-koprusu.jpg",
    "thumb": "sonbahar-koprusu-k.jpg",
    "hd": "sonbahar-koprusu-hd.jpg",
    "w": 2400,
    "h": 1600,
    "credit": "Dominicus Johannes Bergsma",
    "license": "CC BY-SA 4.0",
    "source": "https://commons.wikimedia.org/wiki/File:S-charl,_Clemgia_zijrivier_van_de_Inn._12-10-2024._(d.j.b)_04.jpg"
  },
  {
    "key": "balikci-kulubeleri",
    "name": "Balıkçı kulübeleri",
    "nameEn": "Fishing huts",
    "file": "balikci-kulubeleri.jpg",
    "thumb": "balikci-kulubeleri-k.jpg",
    "hd": "balikci-kulubeleri-hd.jpg",
    "w": 2400,
    "h": 1732,
    "credit": "W.carter",
    "license": "CC BY-SA 4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Fishing_huts_reflected_in_the_ice_at_Fisket%C3%A5ngen,_Kungshamn.jpg"
  },
  {
    "key": "boyali-ev",
    "name": "Boyalı köy evi",
    "nameEn": "Painted cottage",
    "file": "boyali-ev.jpg",
    "thumb": "boyali-ev-k.jpg",
    "hd": "boyali-ev-hd.jpg",
    "w": 2400,
    "h": 1589,
    "credit": "Jakub Hałun",
    "license": "CC BY-SA 4.0",
    "source": "https://commons.wikimedia.org/wiki/File:20170815_Zalipie_5497_DxO.jpg"
  },
  {
    "key": "sonbahar-deresi",
    "name": "Sonbahar deresi",
    "nameEn": "Autumn stream",
    "file": "sonbahar-deresi.jpg",
    "thumb": "sonbahar-deresi-k.jpg",
    "hd": "sonbahar-deresi-hd.jpg",
    "w": 2400,
    "h": 1517,
    "credit": "Eric Kilby from Somerville, MA, USA",
    "license": "CC BY-SA 4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Birks_of_Aberfeldy_(55085667062).jpg"
  },
  {
    "key": "sveti-stefan",
    "name": "Sveti Stefan adası",
    "nameEn": "Sveti Stefan island",
    "file": "sveti-stefan.jpg",
    "thumb": "sveti-stefan-k.jpg",
    "hd": "sveti-stefan-hd.jpg",
    "w": 2400,
    "h": 1350,
    "credit": "Marcin Konsek",
    "license": "CC BY-SA 4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Sveti_Stefan_(06).jpg"
  },
  {
    "key": "ay-kapisi",
    "name": "Ay kapısı",
    "nameEn": "Moon gate",
    "file": "ay-kapisi.jpg",
    "thumb": "ay-kapisi-k.jpg",
    "hd": "ay-kapisi-hd.jpg",
    "w": 2400,
    "h": 1622,
    "credit": "Dominicus Johannes Bergsma",
    "license": "CC BY-SA 4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Doorgang_in_muur._Locatie,_Chinese_tuin_Het_Verborgen_Rijk_van_Ming._Locatie._Hortus_Haren_01.jpg"
  }
];

if (typeof module !== 'undefined') module.exports = YAPBOZ_ART;
else window.YAPBOZ_ART = YAPBOZ_ART;
