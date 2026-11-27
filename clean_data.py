#%%
import pandas as pd

# %%
articles = pd.read_csv("articles.csv")

# %%
articles.head()
# %%
articles.shape
# %%
articles.info()
# %%
articles.describe()
# %%
articles.isnull().sum()
# %%
articles.columns
# %%
articles.to_csv("articles_clean.csv", index=False)
# %%
tops = articles[articles["product_group_name"] == "Garment Upper body"]
tops.shape
# %%
tops = tops[tops["index_group_name"] != "Baby/Children"]
tops.shape
# %%
tops["product_type_name"].value_counts()
# %%
tops = tops[[
    "article_id", "prod_name", "product_type_name",
    "colour_group_name", "graphical_appearance_name",
    "index_group_name", "detail_desc",
]]

# %%
tops = tops.dropna(subset=["detail_desc"])
tops = tops.drop_duplicates(subset=["article_id"])
tops.shape
# %%
tops = tops.sample(n=3000, random_state=42)
# %%
print(tops["article_id"].head())
tops.to_csv("articles_clean.csv", index=False)
# %%
