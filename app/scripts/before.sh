# bash scripts/before.sh NAME : puts the last release's file of that name into before/, or nothing when there is none
mkdir -p before; curl -fsSL --retry 3 -o "before/$1" "https://raw.githubusercontent.com/${GITHUB_REPOSITORY:-itstnjz/traverse}/apps/$1" || { rm -f "before/$1"; echo "no earlier $1"; }
