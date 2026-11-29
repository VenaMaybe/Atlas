# Solar-neighborhood import test

Open `nearby-systems.json` using **Open JSON** in the editor. It is a separate project;
your current map is not replaced until you choose to open it. Alternatively, start a
New project, import `nearby-systems.csv`, enter catalog name **HYG Solar-neighborhood sample**
and release **4.1**, preview, confirm the system grouping, and import. Zoom out to view
the outer neighbors. The green cube marks the Sun, and Y is height above the Galactic plane
through the Sun.

This is a small, curated sample: Solar System, Alpha Centauri, Barnard's Star, Wolf 359,
Lalande 21185, Sirius, Ross 154, Ross 248, Epsilon Eridani, Lacaille 9352, Ross 128,
Procyon, and Tau Ceti. These are historical catalog positions, not a complete or current
census of nearby systems. No positions have been propagated from epoch 2000.0 to today.

## Source and attribution

Data: **HYG v4.1**, David Nash / Astronomy Nexus and HYG contributors, combining the
Hipparcos, Yale Bright Star and Gliese catalogs. The selected rows are retained verbatim
as field strings in `nearby-hyg-source.json`.

- [HYG source and field documentation](https://github.com/astronexus/HYG-Database/blob/main/hyg/README.md)
- [Pinned source CSV](https://raw.githubusercontent.com/astronexus/HYG-Database/3bf37f4b2d5460e1278286320d1d62fab9b493c1/hyg/CURRENT/hygdata_v41.csv)
- Source revision: `3bf37f4b2d5460e1278286320d1d62fab9b493c1`.

**The source subset and adapted CSV/JSON datasets are licensed under
[Creative Commons Attribution-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-sa/4.0/).**
Keep this attribution with redistributed examples and adapted datasets. This attribution
does not imply endorsement by the catalog authors or ESA.

## Transformations and grouping decisions

HYG provides equatorial Cartesian coordinates in parsecs, epoch/equinox 2000.0.
The builder rotates the vectors using the equatorial-to-Galactic matrix in
[ESA Gaia DR3 documentation, equation 4.62](https://gea.esac.esa.int/archive/documentation/GDR3/Data_processing/chap_cu3ast/sec_cu3ast_intro/ssec_cu3ast_intro_tansforms.html).
This treats the HYG J2000 axes as the equatorial reference for a visualization;
it is not a new astrometric reduction or a correction of catalog errors.

The CSV stores conventional Galactic Cartesian X/Y/Z in parsecs. Our existing importer
then converts parsecs to light-years and maps `(X, Y, Z)` to scene `(X, Z, -Y)`.
Rotation and unit conversion preserve the source XYZ-vector lengths. Raw equatorial coordinates, catalog
distance, Hipparcos/Gliese identifiers, source URL, license and primary identifiers are
retained as extra CSV fields and JSON provenance. The resulting digits do not increase
the accuracy of HYG's rounded coordinates. Distance uncertainties are unknown here and
remain blank/null; they are not invented.

The source's `dist` field and XYZ-vector length are not always identical. For example,
Ross 248 has listed distance 3.1686 pc but XYZ length about 3.164627 pc (a difference
of about 0.013 light-years). This example preserves XYZ rather than silently rescaling
it to match `dist`. Both values remain available in provenance. No cause for the
catalog discrepancy is assumed, and it is not treated as a measurement uncertainty.

HYG gives Sol a 0.000005 pc plotting offset. We explicitly set the Solar System to zero
in this Sun-centered project, retaining HYG's offset in the original-source fields.

Each map marker represents a system using one representative star's position, not a
computed system barycenter. Sirius uses A, Procyon uses A, and Alpha Centauri uses A
(Rigil Kentaurus). Their companions are not separate system markers. Proxima is grouped
with Alpha Centauri; see [the observational study of Proxima's orbit](https://doi.org/10.1051/0004-6361/201629930).
Other markers use their corresponding HYG record. This is an explicit curated grouping,
not an automatic inference of membership or a guarantee of complete component lists.

## Rebuilding and checking

CSV importing is currently parked in `test csv data in/` and disconnected from the editor UI.
The existing project JSON can still be opened normally.

Run `node "test csv data in/build-nearby-example.mjs"` from `map2` to rebuild the CSV/project from
the checked-in source subset, without network access. `--refresh` fetches the upstream
HYG catalog, resolves its revision, extracts these rows and regenerates the examples.
Normal tests run offline with `npm test`.

Checks cover imported counts and IDs, expected distances from the catalog, Galactic
orientation, the exact Sun origin, duplicate imports, JSON round trips, and batch-delete
undo/redo with the real records. Browser testing also opens the project and imports the CSV
through the visible controls, verifies inspector edits preserve provenance, saves/reopens,
and exercises deletion and history.
