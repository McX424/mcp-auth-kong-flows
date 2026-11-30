cd /workspace/presentation
for f in 0 1 2; do for t in dark light; do
google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --window-size=1920,1080 --virtual-time-budget=4000 --screenshot=/workspace/presentation/flow$f-$t.png "file:///workspace/presentation/src/flow.html?flow=$f&theme=$t" 2>/dev/null
done; done
ls -la /workspace/presentation
