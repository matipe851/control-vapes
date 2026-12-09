# Busca el precio del Elf Bar Ice King 40K y del EBCREATE BC Pro 40K en tiendas online y guarda precios-mercado.json
# Lo corre GitHub Actions todos los días (ver .github/workflows/precios-mercado.yml)
import json, re, urllib.request, datetime, statistics

MODELOS = {
    "ik": [
        ("Cloud Imports", "https://cloudimports.com.ar/productos/elfbar-ice-king-40000-grape-ice/"),
        ("Ofertas La Plata", "https://www.ofertaslaplata.com.ar/productos/vaper-desechable-elfbar-ice-king-40-000-puffs/"),
        ("Goat Vape", "https://goatvape.com.ar/categoria-producto/elfbar/elfbar-ice-king-40k/"),
    ],
    "bc": [
        ("Goat Vape", "https://goatvape.com.ar/producto/elfbar-ebcreate-bc-pro-40k-golden-berry/"),
        ("Dark Vape", "https://darkvape.shop/tienda/vapes-descartables/mas-de-20000-puffs/elfbar-ebcreate-bc-pro-40k/"),
        ("Calvape", "https://calvapetienda.com/tienda/vape-desechable-elfbar-ebcreate-bc-pro-black-mint-40k-puffs-cybertech-autofill/"),
    ],
}

def bajar(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36", "Accept-Language": "es-AR"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "ignore")

def num(txt):  # "$31.990,00" -> 31990
    t = re.sub(r"[^\d,\.]", "", txt).replace(".", "").split(",")[0]
    return int(t) if t else 0

ok = lambda v: 5000 < v < 200000

def precio(html):
    # Tiendanube
    m = re.search(r'tiendanube:price"\s+content="([\d\.]+)"', html)
    if m and ok(int(float(m.group(1)))): return int(float(m.group(1)))
    m = re.search(r'itemprop="price"\s+content="([\d\.]+)"', html)
    if m and ok(int(float(m.group(1)))): return int(float(m.group(1)))
    m = re.search(r'property="product:price:amount"\s+content="([\d\.]+)"', html)
    if m and ok(int(float(m.group(1)))): return int(float(m.group(1)))
    # JSON-LD de WooCommerce: el primer "price" del producto (es el precio con descuento, no el tachado)
    for bloque in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', html, re.S):
        m = re.search(r'"price"\s*:\s*"?([\d\.]+)"?', bloque)
        if m:
            v = int(float(m.group(1)))
            if ok(v): return v
    # WooCommerce (lista de productos): el precio más repetido
    vals = [num(x) for x in re.findall(r'woocommerce-Price-currencySymbol[^<]*</span>\s*([\d\.]+,\d{2})', html)]
    vals = [v for v in vals if ok(v)]
    if vals: return statistics.mode(vals)
    return 0

try:
    anterior = json.load(open("precios-mercado.json"))
except Exception:
    anterior = {}

ahora = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
hoy = ahora[:10]
modelos_ant = anterior.get("modelos", {})
if "ik" not in modelos_ant and anterior.get("minimo"):  # archivo viejo: solo Ice King arriba de todo
    modelos_ant["ik"] = {k: anterior.get(k) for k in ("actualizado", "minimo", "promedio", "tiendas", "historial")}

modelos = {}
for mk, tiendas in MODELOS.items():
    res = []
    for nombre, url in tiendas:
        try:
            p = precio(bajar(url))
        except Exception as e:
            print(mk, nombre, "error:", e); p = 0
        print(mk, nombre, p)
        if p: res.append({"tienda": nombre, "url": url, "precio": p})
    ant = modelos_ant.get(mk) or {}
    if res:
        ps = [r["precio"] for r in res]
        d = {"actualizado": ahora, "minimo": min(ps), "promedio": round(sum(ps) / len(ps)), "tiendas": res}
        hist = [h for h in (ant.get("historial") or []) if h.get("fecha") != hoy] + [{"fecha": hoy, "minimo": d["minimo"], "promedio": d["promedio"]}]
        d["historial"] = hist[-60:]
        modelos[mk] = d
    elif ant:
        print(mk, "no se pudo leer ningún precio; se deja el anterior.")
        modelos[mk] = ant

if modelos:
    ik = modelos.get("ik") or {}
    # arriba de todo queda el Ice King, para que las versiones viejas de la planilla sigan andando
    data = {"actualizado": ahora, "minimo": ik.get("minimo"), "promedio": ik.get("promedio"), "tiendas": ik.get("tiendas", []),
            "historial": ik.get("historial", []), "modelos": modelos}
    json.dump(data, open("precios-mercado.json", "w"), ensure_ascii=False, indent=1)
else:
    print("No se pudo leer ningún precio; se deja el archivo anterior.")
