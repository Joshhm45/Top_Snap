import os, glob, shutil, zipfile, tempfile, pandas as pd
from concurrent.futures import ThreadPoolExecutor
from kaggle.api.kaggle_api_extended import KaggleApi

COMP = "h-and-m-personalized-fashion-recommendations"

api = KaggleApi()
api.authenticate()

df = pd.read_csv("articles_clean.csv", dtype={"article_id": str})
df["article_id"] = df["article_id"].str.zfill(10)   # put back the leading 0 if missing
print("Products to download:", len(df))

os.makedirs("images", exist_ok=True)

def download(article_id):
    out = f"images/{article_id}.jpg"
    if os.path.exists(out):
        return True
    remote = f"images/{article_id[:3]}/{article_id}.jpg"
    tmp = tempfile.mkdtemp()
    try:
        api.competition_download_file(COMP, remote, path=tmp, quiet=True)
        for z in glob.glob(f"{tmp}/**/*.zip", recursive=True):
            zipfile.ZipFile(z).extractall(tmp)
        found = glob.glob(f"{tmp}/**/{article_id}.jpg", recursive=True)
        if found:
            shutil.move(found[0], out)
            return True
        return False
    except Exception:
        return False
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

done = 0
def download_and_count(aid):
    global done
    ok = download(aid)
    done += 1
    if done % 100 == 0:
        print(f"  {done}/{len(df)}")
    return ok

with ThreadPoolExecutor(max_workers=4) as pool:
    ok = list(pool.map(download_and_count, df["article_id"]))

df = df[ok]
df["image"] = "images/" + df["article_id"] + ".jpg"
df.to_csv("products.csv", index=False)
print(f"Done: {len(df)} of {len(ok)} images downloaded → products.csv")