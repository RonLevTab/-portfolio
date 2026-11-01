# Ron's project loops

The silent 8 s loops on Ron's projects plates, made with HyperFrames: one scene per project in
`compositions/`, played back to back by `index.html` (1420x1016, the plate's shape).

    npx hyperframes preview                         # look and edit
    npx hyperframes render -o renders/loops.mp4      # the 96 s film
    python split_loops.py                            # one loop + poster per project into assets/work/loops

`prep_assets.py` rebuilt `assets/` from the sources (the BUAS repos, the Canva deck, the live sites);
its paths point at Ron's machine. `split_loops.py` reads the film from the scratch path it was made in:
point `FILM` at `renders/loops.mp4` here before running it again.
