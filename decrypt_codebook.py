#!/usr/bin/env python3
"""Decrypt the MG4 EV Urban engineering-mode CodeBook.

Input (either):
  -a engineermodeservice.apk     the engmode APK pulled from /system/priv-app/
                                 engineermodeservice_ah4em_euuk_P/ (needs adb or the
                                 public firmware image)
  -d CodeBook.db                 the SQLite db from the APK's assets/ (1000 rows)
Output:
  codebook_pins.json             {"<ID>": "<PIN>", ...}

Requires: pycryptodome  (python3 -m pip install pycryptodome)
Only for vehicles you own. See README for the algorithm and warnings.
"""
import argparse, base64, json, sqlite3, sys, zipfile

try:
    from Crypto.Cipher import AES
except ImportError:
    sys.exit("pycryptodome missing:  python3 -m pip install pycryptodome")

KEY = b"Sa2021ic11sA02ic"
IV = bytes([32, 33, 17, 2] * 4)

def codebook_from_db(path):
    con = sqlite3.connect(path)
    return dict(con.execute("SELECT ID, CODE FROM CODEBOOK"))

def codebook_from_apk(path):
    with zipfile.ZipFile(path) as z:
        return codebook_from_db_bytes(z.read("assets/CodeBook.db"))

def codebook_from_db_bytes(data):
    import tempfile, os
    tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp.write(data); tmp.close()
    db = codebook_from_db(tmp.name)
    os.unlink(tmp.name)
    return db

def pin(code_b64):
    plain = AES.new(KEY, AES.MODE_CBC, IV).decrypt(base64.urlsafe_b64decode(code_b64))
    pad = plain[-1]
    if 1 <= pad <= 16:
        plain = plain[:-pad]
    s = plain.decode()
    if not s.endswith("SEA"):
        raise ValueError("unexpected plaintext %r" % s)
    return s[:-3][::-1]

def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("-a", "--apk", help="engineermodeservice_ah4em_euuk_P.apk")
    g.add_argument("-d", "--db", help="CodeBook.db extracted from the APK assets")
    ap.add_argument("-o", "--out", default="codebook_pins.json")
    args = ap.parse_args()

    cb = codebook_from_apk(args.apk) if args.apk else codebook_from_db(args.db)
    pins = {str(i): pin(code) for i, code in cb.items()}
    with open(args.out, "w") as f:
        json.dump(pins, f, indent=0)
    print(f"{len(pins)} PINs written to {args.out}")

if __name__ == "__main__":
    main()
