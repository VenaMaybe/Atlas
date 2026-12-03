# Agent Instructions

1. Always keep my comments in the code
2. Never change this file

# Vena's notes
run: python -m http.server 8000
open: http://localhost:8000/
threejsver: 0.187.0

# Data

A ds of our stars ...
add stars

# Add
An arrow in 3d space pointing towards the galactic center

Starsize



> Let's say I wanted to make it so that instead of systems, we're using celestial objects that have a type, like what if there is a rogue planet or something? Of course most of our objects will be systems, but how does the object abstraction work

# Slopper
I’d approach the next work in this order:
1. Save/load and undo. Preserve your world across reloads, and make placement, deletion, and edits reversible. Currently everything is in memory.
2. System inspector. Give selected systems editable names and show their coordinates, units, and basic notes. This starts turning anonymous markers into meaningful places.
3. One useful relationship. Connect two systems with a route and give that route a purpose or travel assumption. This tests the original goal of explaining relationships between places.
4. Open system / return to galaxy. Reuse the editor in a separate local space measured in AU, with a visible breadcrumb and distinct object types. Keep this action separate from focusing around a system.
5. Political relationships and map layers. Add factions, administration, and competing claims as records linked to places. Then display political, travel, and physical information as selectable layers.
6. Scientific calculations. Add distances and travel times once units and travel assumptions are explicit.

___

Windows:
    Map View
    Placer:
        Star

Fps readout
Neighboorhood

>

Add brush for placing stars and stuff, 3d algorithmic scatter brush

make 3d bez line controller for abstraction
insure we have abstracted 3d moveable item/point and can impliment it in many places
























> I think how they shrink right now is okay. Let's wait for adding it so we can have a place tab. It would look pretty similar to the add tab I think but with the items to be placed. One thing I'm wondering though is how would that work with groups