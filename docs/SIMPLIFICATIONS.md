# Simplifications

Where the calculation knowingly differs from the real atmosphere. The formulas are in `docs/SPEC.md`.

## Generated profile

`src/atmosphere/profile.ts`

- One analytic shape for every day. Only the moisture near the ground changes; the temperature at the ground is always 300 K and the tropopause is always at 12 km.
- The pressure at the ground is 1000 hPa. Central Kansas lies several hundred meters above sea level, so the real pressure there is lower.
- There is no sharp inversion above the moist layer, although it is common on real storm days. CIN comes only from the smooth profile.
- The profile ends at 15 km.

## Parcel ascent

`src/atmosphere/parcel.ts`

- The parcel starts at the ground with the temperature and moisture of the lowest level. The mean of the lowest layer and the most unstable level are not considered.
- The parcel does not mix with the air around it. Real updrafts take in dry air and are weaker than CAPE suggests.
- The parcel always has the pressure of its surroundings, and nothing pushes the air back down.
- Water falls out as soon as it condenses (pseudoadiabatic ascent): its weight does not slow the parcel, and its heat is lost to it.
- There is no ice. The heat released by freezing is missing, and saturation is always over liquid water.
- The heat of vaporization is the same at every temperature, and the heat capacity is that of dry air.
- LFC is the first and EL the last height with positive buoyancy above the cloud base. Stable layers between them are not subtracted from CAPE and are not counted in CIN.
- Without an LFC, CAPE and CIN are both 0, although such a day has a barrier. The absence shows in `lfc` and `el`, which are `null`.
- The search for the cloud base stops at 40% of the surface pressure, about 7 km up. Only air with almost no moisture gets there.

## Real soundings

`src/atmosphere/raob.ts`

- The balloon drifts tens of kilometers and rises for more than an hour. The sounding is taken as a vertical column at one moment.
- Between reported levels temperature, dew point and wind change linearly with height. The levels are chosen by the weather service so that this is nearly true, but thin layers are lost.
- Missing parts are not guessed: an incomplete sounding is discarded. Above its last level nothing is known, so a second layer of rising air there would go unnoticed.
- The values are not checked for errors of the instruments, except that the pressure has to fall with height. A calm wind at the ground may be a missing value: KOUN 2013-05-21 has 0 knots.
- The dew point is always that over liquid water, also in the cold air aloft.

## Generated wind

`src/atmosphere/hodograph.ts`

- Every generated day has the same hodograph shape: a quarter circle up to 2 km that turns clockwise, then a straight line with purely westerly shear, then constant wind from 8 km. Only the ground wind and the two sizes change.
- The wind does not depend on temperature and moisture, although in the real atmosphere the shear follows from horizontal temperature differences.
- Friction does not slow the wind in the lowest levels of the sounding.

## Storm motion and wind indices

`src/atmosphere/indices.ts`

- The storm always moves 7.5 m/s to the right of the shear from the mean wind, however weak the shear is. Real deviations vary from storm to storm. Left-moving storms are not considered.
- Without shear the direction to the right of it is undefined, and the storm moves with the mean wind.
- The layers have fixed heights and do not depend on where the inflow and the top of the storm are.
- All layer means are weighted by the pressure over height.
- Between levels, wind and pressure change linearly with height. On widely spaced levels this cuts the curve of the hodograph and makes SRH smaller.
- A sounding that does not reach from the ground to 6 km gives no indices but an error. The missing wind is not guessed.
- STP uses the air at the ground and is never negative. With a hodograph that turns the other way it is 0.

## Vortex and funnel

`src/storm/vortex.ts`

- The vortex is steady, round and the same at every height. Two-celled vortices, with sinking air and weak rotation in the middle, have another profile.
- Far from the core the speed falls as 1/r. Measured profiles often fall more slowly, and then the pressure in the middle is lower.
- The central deficit of this profile is 1.70 `rho * vm²`. [Dergarabedian and Fendell](https://ntrs.nasa.gov/citations/19770021749) (eq. 24) found that about 1.0 agrees well with wind speeds measured on films of tornadoes. With that value the funnel reaches the ground only at speeds 30% higher.
- The pressure balances the rotation alone (cyclostrophic balance), down to the ground. In the lowest tens of meters friction breaks this balance.
- The air density is 1.1 kg/m³ everywhere. The generated days have 1.15 at the ground and less above, and in a strong vortex the density falls together with the pressure. The shape of the funnel does not depend on the density.
- All air below the base is taken to be equally warm and moist, and to cool without exchanging heat. So it condenses at one pressure, that of the base. Drier or rain-cooled air drawn in at the ground would change the funnel there.
- The funnel ignores the energy of the rising air. With the updraft of the game, 0.7 of the maximum speed, a funnel that does not reach the ground would hang up to 14% longer.
- Cloud appears at once where the pressure is low enough. Droplets need about a second or more to grow, so a real funnel can be narrower by tens of meters.
- Water does not leave the funnel, and dust and debris do not weigh on the air.

## Life of the storm

`src/storm/phases.ts`

- The life of the storm is a fixed row of phases with random durations. It is not computed from the flow: the day decides only whether there is a storm, how likely and how strong a tornado is, and where the storm moves.
- Every day with an LFC gives a supercell with a mesocyclone of 20–30 m/s, even with little CAPE, weak shear, or a strong barrier (CIN).
- The outcome is settled at one moment, the end of `rfd`. Between two cycles nothing is remembered: a second tornado is as likely as the first.
- There is one mesocyclone at a time. Before a new cycle the old one weakens and slides 3–5 km east. In a real storm a new one forms there while the old one dies behind it.
- New cycles always appear exactly to the east, and the storm otherwise moves in a straight line at a constant speed.
- The mesocyclone keeps its radius, and its speed does not change while there is a tornado.
- The tornado stands exactly under the center of the mesocyclone and moves with it. Real ones often stand near its edge, and in the rope stage they fall behind the storm and turn off its path.
- The tilt is an offset of the top. It does not follow from the wind. A rope also bends, by tuned curves with drawn directions.
- The highest speed and radius of a tornado and the times when it reaches them are drawn, not computed. Its spin (`vm * rm`) is not conserved: in the rope stage the vortex gets narrow and its wind weaker, so it loses 81 to 97% of its spin before the wind dies. At Union City it was about 73%.
- The weak stage at the beginning of some tornadoes is a drawn row of rises and falls of the wind. It lasts 2 to 5 min, for the game; the two well-timed cases took 10 and 14 min.
- The width and the strength of a tornado are drawn independently. 15% belong to a second group of wide ones, 1 to 1.5 km between the strongest winds. Radars have seen a few that were still wider, and the median of the measured widths is 449 m, that of the game 255 m.
- For the end of its life a tornado counts as no wider than 1 km. So a wide one shrinks more in its last minutes than others.
- A rope gets thin because the radius of the strongest wind shrinks. Radars have seen this in some tornadoes. In others that radius stayed or grew, and probably drier air narrowed the funnel (docs/SPEC.md section 5). In the game a thin rope always has a narrow core.
- Speeds beyond the limits of 30 and 100 m/s are set to the limit, so some tornadoes have exactly these values. With 14 g/kg, 23% on the weak and 7% on the moderate day have 30 m/s, and 3% on the extreme day have 100 m/s; with STP 3.8 it is 20%.

## Wind

`src/storm/wind.ts`, `src/storm/gusts.ts`

- The wind is a sum of separate flows and does not conserve mass: air flows in and out without the vertical wind that this would need. Only the tornado has vertical wind. The updraft of the storm and the downdraft of the RFD are missing.
- A wide tornado takes its rotation from the mesocyclone, whose wind gets weaker by the same circulation at once. Narrower ones, below 700 m between the strongest winds, leave it as it is, so there both winds add up.
- The flows do not act on each other. The RFD does not wrap around the mesocyclone, and does not weaken the inflow where the two meet. Where the mesocyclone, the RFD and the background blow in the same direction their speeds simply add up. With the highest values this gives gusts of about 65 m/s at 10 m above the ground without a tornado.
- The mesocyclone is as strong at 50 m as at 7 km. In real storms the rotation is often weaker near the ground.
- Friction has one form everywhere: a logarithmic profile over open land with a roughness of 5 cm. It only slows the wind and does not turn it. It does not act on the tornado, whose wind is strongest at the ground, where a real one is zero.
- The lowest value of a real sounding is measured at 10 m, but is taken as the wind at the ground.
- The wind of the sounding is read from a table with a step of 10 m. Between closely spaced levels of real soundings this differs by up to 1.4 m/s.
- The axis of the tornado has the velocity of the storm at every height. In the rope stage the upper part of the axis also moves because the tilt grows, by up to tens of m/s, and the wind does not show this.
- The tornado is tilted by moving its horizontal cross sections. The wind circles horizontally, not around the tilted axis.
- Gusts are a pattern that is carried along without changing its shape, everywhere with the same wind, also inside the storm. They have one size, 100 m, no vertical component, and the same share of the speed at every height. In the core of the tornado there are almost none.
- The subvortices follow a timetable, one in every 5 s, with drawn values. They do not come from the instability of the flow that makes real ones, do not act on each other and do not merge. Real ones also live longer than 20 s now and then, and at El Reno the long-lived ones were born mostly in the left rear quarter of the tornado. Here this does not matter.
- What the subvortices turn is taken from the whole tornado at once. Inside their ring the air is a little slower for it. The wind that they would make at the axis is left out.
- A subvortex is upright along the axis of the tornado and has the same size at every height.
- Pressure deficits are added, although the pressure depends on the square of the total speed. The funnel adds them in the same way.
- The pressure deficit of the mesocyclone is left out.

## Precipitation

`src/storm/precipitation.ts`, `src/storm/reflectivity.ts`

- The hook and the area without rain under the updraft do not follow from the flow. The hook has its own source of drops, and the area is cut out of the finished map.
- Each map shows a storm that has always been in its present state. Particles need up to an hour to fall, so in reality the forward flank grows over tens of minutes. Here it has its full length from the start, only weaker, and it fades everywhere at once.
- When the mesocyclone moves to a new cycle the whole precipitation moves along with it. In a real storm the old rain stays behind.
- The day changes only where the precipitation falls. Its amount, the size of the hail and the speed of the updraft are the same with little and with much CAPE and moisture.
- Drops keep their size. They do not collide, break up or evaporate, and hail does not melt or grow. In dry air real rain near the edges would not reach the ground.
- Ice turns into rain between 4.8 and 4 km on every day, whatever the temperature.
- Rain does not act on the wind: it does not cool the air, and the RFD does not depend on it. The wind does not take the updraft of the particles into account.
- Water that hangs in the updraft is not in the map. It contains only what falls through a level.
- The precipitation has no cells or streaks. The map is smooth over about 2 km, so the hook is a little wider and weaker than the traced particles make it.
- Hail has one diameter at each place, and the reflectivity takes it for the largest stone. Really the largest stones are rare and bigger than the mean.
- The reflectivity of hail is that of small, dry stones. Wet stones reflect more, and stones of several centimeters differ from this law; a limit of 70 dBZ stands in for that.
- Snow and ice aloft are treated as rain in the reflectivity, so the echo there is too strong.
- A day without an LFC has no precipitation, although weak showers are possible.

## The storm on the page and on the GPU

`src/storm/moment.ts`, `src/render/wind-nodes.ts`, `src/render/storm-nodes.ts`

- Between two steps of 0.1 s everything moves in a straight line. The subvortices are the exception: where they are and how strong follows from the time.
- When a phase or a tornado begins, the page shows it at the next step, up to 0.1 s of the storm late.
- The GPU calculates with 32 bits and reads the gusts and the rain through the texture filter. The differences from the CPU are measured in SPEC section 10, task 2.1. Only the CPU decides anything in the game.
## Sky and sun

`src/atmosphere/sun.ts`, `moon.ts`, `planets.ts` and `stars.ts` beside it, `src/render/sky-model.ts`, `src/render/sky-nodes.ts`, `src/render/sky.ts`

- The whole game area has the sun of one place, 38.5° N, 98.5° W. The present rules of daylight saving time are used for every year.
- Refraction moves only the position of the sun. Its disc is not flattened, and light goes in straight lines.
- The air is clear everywhere. The storm shades the haze only in the pass of the cloud, see "Drawing the cloud", and does not reflect light into it. The light from the sky does not know about clouds; whoever draws a surface multiplies it by a share.
- The haze follows only the moisture at the ground, with tuned visual ranges from 100 to 20 km. Real haze depends more on how much dust, smoke and salt is in the air, and on the relative humidity. It has one density profile without layers, is the same everywhere on the map, and scatters all colors equally.
- The moisture of a day is drawn from seven values with chosen shares, not from measured days, and the wind is the same on all of them.
- Light that was scattered more than twice is taken as equal in all directions and as if the surroundings were like the point itself. This is the approximation of the method, and it is least exact in dusk.
- Light has three colors instead of a spectrum. They were fitted for the sky and the sunlight. Sunlight within a few degrees of the horizon has too much or too little blue.
- The planet has one ground color. The light that it sends up does not change with the fields, and with the shadow of the cloud only where it falls on the cloud.
- The ground of the game is flat and the air is round. At a distance of 100 km the round ground would be 800 m lower.
- After sunset the light falls until everything is black. There are no lights of towns. Moon, planets and stars are calculated, but not drawn yet.
- The places of the moon are good to about 0.02°, with the largest terms of its orbit and the Earth as a ball. Its brightness knows neither the changing distance of the sun nor the difference between the waxing and the waning moon.
- Mars, Jupiter and Saturn exist only from 20 to 23 May 2016, on straight lines and with a fixed brightness. There are no other planets.
- The stars are those of an evening in May, down to magnitude 3.7. On other dates a part of the sky has none. They do not move among each other, and variable stars have a fixed brightness; that of Dschubba is an estimate.
- Which stars are seen follows a fitted rule: one value for the air of every day, the height of the sun, and a circle around the moon that is the same for every phase. A thin moon hides as many stars as a full one.
- The disc of the sun is about a thousand times darker than the real one, because the numbers of the picture end earlier. There is no glare from the lens or the eye.
- The exposure follows the light by a formula and not the picture: that of a clear day, and under the cloud a part of what the cloud leaves around the camera, from 7 places and without the detail of the cloud. An eye would also react to where it looks, for example to the bright strip at the horizon.
- The whole picture has one exposure. An eye sees the bright horizon and the dark field at the same time better than this. Right under the storm the sky at the horizon becomes nearly white. At dusk the field there would be nearly black without the light that is added after sunset.
- How far and how fast the exposure opens is tuned. While the storm is paused it changes at once.
- The look `footage` is style. Its exposure of the evening is a curve for the height of the sun. A real camera measures the picture: it would change when the bright cloud leaves it, and would not leave the field alone. The noise is laid over the finished picture and does not depend on the light that the scene really has. In this look flashes are a quarter weaker by day and a twentieth at night.

## Ground and grass

`src/render/ground*.ts`, `src/render/grass*.ts`, `src/render/field*.ts`, `src/config/field.ts`

- The ground is flat, without the curve of the Earth, hills, creeks, trees, houses or roads. It ends 100 km from the camera.
- The fields are random. Only the grid of one mile, the sizes of the fields and the kinds of crops follow central Kansas; the shares and colors of the crops are tuned by eye and not taken from statistics, except how much of the wheat is coloring.
- A blade bends at once and takes the shape for the wind of this moment. It has no mass and does not swing back after a gust. The small swinging is a sine wave.
- The waves over the wheat are drawn, not computed: packets of cosine waves at random places, with the measured frequency and speed. No air moves over the crop, and the waves do not act on the wind. The player does not feel them.
- For the look the waves differ from what was measured. Their brightness changes more than the bend alone would give. The crests are wider, half as strong up to 3.2 m from their middle, where an eddy reaches 0.9 m. A single packet may be up to 45% longer or shorter and then runs as much faster or slower, so some leave the measured range. A trough changes the wind less than a crest.
- What one sees of the waves depends on the height of the camera: between 3 and 10 m the weak ones disappear. They end about 120 m from the camera, farther away only the gusts are seen.
- Where the wheat is pressed down in a storm, and how much of the waves is left there, is tuned. No measurement was found.
- All fields of wheat stand at the same height with the same share of ears, whatever their color. The ripeness is drawn for every field on its own, although in Kansas the south turns before the north. It stays the same through the season.
- The law of the bend is chosen for its shape: in proportion to the square of the wind at first, with a limit in a storm. It was not fitted to measurements, and `bendSpeed` of each crop is tuned.
- All blades feel the wind 1 m above the ground, short grass too, which stands in much weaker wind. The stand does not slow the wind down.
- Grass never breaks, lies down for good, or flies away, not even in a tornado, and nothing flattens it: no vehicle, hail or rain.
- Blades cast no shadows. The dark between them is painted by the height along the blade. The light on a stand is that on a level surface, brighter with the sun behind the viewer.
- A blade stands for many real ones: there are about 165 per square meter close to the camera, and wheat has several hundred stalks. All plants of a field have nearly the same height.
- Farther than 8 km from the camera the ground shows the wind of the edge of the wind map. In the coarse grids gusts smaller than 16 or 64 m are missing.
- In calm air the field within about 20 m is slightly brighter than beyond, because there one sees single blades.

## Shape of the cloud

`src/storm/cloud.ts`, `src/storm/cloud-noise.ts`

- The cloud is put together from simple bodies with fixed rules. It is not computed from the moisture or the vertical wind, and it does not act on them. The wind of `src/storm/wind.ts` does not carry it.
- The parts keep their form: the tower is round, the wall cloud is a cone with a lopsided rim that turns like a solid body, and the clear slot is an arc cut out of the cloud, open upward for at most 3 km. There is no shelf cloud, and no scud apart from the shreds of the tail cloud.
- The mammatus are noise. It decides where they hang, not the sinking air or the falling ice that make real ones, and the time after which they form is tuned. Single pouches do not grow and dissolve: the pattern moves with the anvil. The folds and pouches on the rear of the storm are another noise, chosen for the look from there.
- Every storm of a day has the same large shape. The seed changes only the detail, the sizes in the flanking line, the size and the bend of the tail cloud, and what follows from the state.
- The tower grows by the clock of the phase `tower`, 5 to 10 minutes from an empty sky to the EL. Real ones need longer.
- The cloud over the rain follows the rain maps, which show a storm that has always been in its present state. So it has its full length after a few minutes, and it changes everywhere at once. The maps are computed for a `mesoR` of 2.5 km and without the hook.
- The rain falls from the cloud of the same moment. On days with a low EL the particles start above the top of the cloud.
- When a new cycle begins, the whole cloud moves 3 to 5 km with the mesocyclone. In a real storm a new updraft grows beside the old one.
- The base of the wall cloud is 0.55 LCL on every day. With an LCL of 5 km it is lowered by 2.2 km, much more than real ones.
- The detail turns like a solid body at a constant rate, whatever `mesoV` is. In a real mesocyclone the parts at different distances turn at different rates.
- The downwind rim of the anvil is frayed by noise with a tuned size, and the cloud over the rain goes over into it in a tuned curve. Neither follows from the wind or from falling ice.
- Where the anvil has round heads, beside the tower, is a tuned blend by place. It does not follow from the strength of the updraft or of the wind. Small pieces of cloud float free in front of this side.
- The detail repeats every 12.8 km, along the wind of the anvil every 38 km. From above the repetition can be seen in the anvil.
- The anvil has the direction of the wind at the EL alone. The storm does not disturb this wind, and the anvil does not spread farther upwind against it when the updraft is strong. It reaches at most 70 km.
- After the end the thin anvil stays and does not dissolve. It moves with `pos` instead of with the wind at the EL.
- A day without an LFC has one larger cumulus in place of the storm, besides the small ones, see below.
- The tiers around the tornado and the grooves of the tower are tuned spirals. They do not come from layers of the air or from the flow.
- The bands and lumps of the underside are noise that is turned as a whole. They do not follow the wind of the inflow. Pieces that come off the wall cloud are peaks of this noise, not scud that forms and is drawn in.
- Calm and wild places of the cloud, the plates around the lower tower and the bands under the base come from noise and tuned rules, not from the updraft or from layers of moist and dry air. The plates have one spacing on all days. Only their strength follows `mesoV` and the storm-relative helicity.
- The tail cloud is a bent band from the wall cloud toward the heaviest rain, on every day with a wall cloud. It does not come from moist air that rises beside the rain, and it does not change the rain or the wind. Its size, its slope and the pattern of its lumps, which moves toward the wall cloud at one speed, are tuned and not computed. How they differ from storm to storm and change with the time is drawn from the seed and does not follow from the wind or the rain.

## Drawing the cloud

`src/render/cloud.ts`, `src/render/cloud-light.ts`, `src/render/cloud-nodes.ts`, `src/config/cloud-drawing.ts`

- Light from the horizon under the base comes from one direction, that of the inflow, or that of the sun while it is low and until it is 5 degrees below the horizon, with the color of the clear sky there. Rain that hides that side does not weaken it. The other sides give only a small even share.
- After sunset the shadow of the storm near the ground is that of a sun at the horizon: the way to the sun does not go down there. Real shadows end with the sunlight, but here the light from the side on the field depends on them. Higher up the way goes down with the sun.
- From a sun at 2 degrees on, about 20:30 in May, the field under the storm gets more light from the horizon than there is: 4 times as much at sunset, 5 times at -0.5 degrees, up to 21 times at -5 degrees. The storm gets a small share of that from the land. Otherwise the tone mapping, which is steep in the dark, makes the field black in 15 minutes. The land also loses color then, most of it in the shadow of the storm, as for an eye in the dark. An overcast day has only the loss of color.
- After sunset the clear sky at the horizon toward the sun is up to 3.8 times as bright as the tables say, because these fall 2 to 3 times faster than measured. The factor is tuned by height above the horizon and by angle to the sun, and by those measurements at one angle only. The haze before distant things and the light from the whole sky do not get it.
- Lumps smaller than 70 m are in the picture only, not in the shadows and not on the CPU.
- Droplets and ice scatter alike: one extinction for the density 1, one phase function with a single peak, no absorption, no color. There are no glory, halo or green light in the cloud. The rainbow is in the rain, see below.
- Light that was scattered many times follows a formula fitted to flat clouds. It knows only the way to the sun, not the shape around a point. Thin parts with an optical thickness around 5 are too bright.
- The parts of the cloud do not light each other, and the ground gets only what the sky and the sun send through the cloud. Light that the cloud scatters down to the ground from its sides is missing.
- The light more than 400 m from a point comes from cells of 0.4 km near the storm and up to 4 km far from it. The edge of the shadow on the ground is blurred, mostly outward, and small gaps in the cloud make no rays of light.
- The light is up to 20 frames old, so a fast playback shows it late.
- The haze in the shadow gets darker by a tuned share. It is not computed how much of it is direct sunlight, and the shadow is read in 16 places along a ray up to 60 km.
- The rain does not darken the light on the ground or in the cloud, and the exposure does not know it. Only the cloud does that.
- A ray has at most 224 steps, and late ones are longer. After a long way close to the cloud it can miss small pieces of cloud and thin gaps, and the ragged edge of the underside gets rough there.
- Every pixel has one distance to the cloud, a mean. An object inside thin cloud is therefore cut off at this distance instead of fading.
- The darker creases of the surface follow the noise and not the real openness of a place.
- The picture is computed at a ninth of the pixels, on Retina screens at a sixteenth, and completed over frames. Gaps narrower than about two pixels flicker and have small steps at their edges.
- Seen from farther than 10 km, parts of the picture in which everything is farther away than 8 km get their rays only in every other frame while the view is still. A change of the storm shows there up to one frame later and settles in twice the time.

## Small cumulus

`src/storm/cumulus.ts`, `src/render/cumulus-nodes.ts`, `src/config/cumulus.ts`

- Their base is at 1.3 heights of the LCL, a choice of the author for the look. The air of the day gives the LCL, and measured bases follow it closely. The storm keeps its base at the LCL, so on the usual day it is 300 m lower than theirs.
- They stand in banks, much closer to each other than measured (2.7 to 3.1 heights of the LCL from one to the next), with more empty sky between. This too was chosen for the look. The measured widths hold for the parts of a bank and not for a whole bank.
- The smallest clouds, below 0.36 heights of the LCL, are left out. Measured, those below about a third have 5% of the cover.
- The cover follows only the height of the LCL, with a tuned line. The time of day, the inversion and the moisture above the ground do not change it.
- They do not live: each keeps its age, size and shape for the whole run and only drifts. All of them move with one wind, and the lumps climb at a constant rate. The field repeats after 41 km.
- Every cloud has one flat base at the same height and one surface over each place from above, so nothing hangs over. Dissolving ones are thin and torn by tuned numbers.
- The storm holds them down by the distance from the mesocyclone and by the edge of the anvil and its shadow, with tuned distances. Near the anvil there are none, which is a choice for the look. They get thinner there. The air that sinks is not computed.
- In the shadow of the storm they get tuned shares of the light of the sky, of the ground and of the horizon, `beside` and `inShadow`. The shadow of a small cloud on the field under the storm gets half of the light of the strip of sky at the horizon, also a tuned share.
- They do not act on the storm, the wind or the rain, and no thermals belong to them.
- Lightning does not light them.
- They throw shadows on the field, but not on each other, on the storm, in the haze or on the rain. A cloud shades itself by the column over a place, not by its true shape toward the sun. The shadow of the storm on them is read once for each ray.
- The droplets grow with the height by one formula for all clouds. The light that comes through is a tuned share of what two streams give.
- They fade from 10 km on and are gone at 28 km, for a soft horizon and for speed. Real ones can be seen farther in clear air.
- The tops of small clouds lose 0.8 of the light of the sky from above near sunset, chosen by eye. A real top keeps it and is lit by the zenith.

## Cirrus

`src/storm/cirrus.ts`, `src/render/cirrus-nodes.ts`, `src/config/cirrus.ts`

- There is always some cirrus, over 40 to 65% of the sky. Over Oklahoma it was measured only about a quarter of the time.
- Its amount comes from the seed and not from the moisture aloft, which is the same on every generated day.
- It is a flat layer without thickness, at one height and with one distance for each pixel. A real one is 1 to 2 km thick, and its streaks hang down.
- The streaks are drawn along the wind. They do not fall and are not computed from the change of the wind with height, which generated days do not have there. Their length, width and bends are tuned.
- It keeps its shape while it drifts, and repeats after 205 km along the wind and 82 km across it.
- The storm does not change it: no ice is added near the anvil and none is taken away.
- It throws no shadow on the field or on other clouds, and the storm throws none on it.
- Its light toward the sun and at dusk is a tuned share of the real one. Light that is scattered more than once is left out.
- It has no halo. About a quarter of the cirrus measured over Munich had one.

## Contrast, color and light

Agreed with the author on 2026-12-25, for the style of the picture and against realism. `src/config/cloud-drawing.ts` (`lowSun`, `vapor`), `src/config/rain.ts`, `src/config/sky.ts`

- Below twice the height of the base a third of the rain is drawn before the sky, the storm and the tornado, and all of it from four times that height, except in the core, where all of it is drawn. So one sees them farther through rain in the picture than the rain of the game would allow. The ground has all of the rain before it, so at the horizon the field fades more than the sky just above it. Radar and rain at the vehicle have all of it.
- When the sun is low, light comes in under the storm that the cloud would stop, and on the underside most of the real sunlight is left out. Its strength, color and slope are tuned. The rain between the sun and the storm does not weaken it; only the rain at the camera does, and only on the field.
- The shadow of the storm is teal by day, gray-blue if the CAPE of the day is low, blue in the evening, violet toward sunset and slate blue at night. This follows only the height of the sun and the CAPE and is painted: the color does not come from the light or from what is in the cloud. Plants in the shadow have the color of straw, whatever grows there.
- Thin vapor beside the walls of the cloud hides narrow gaps. It is not in the density of the cloud that the CPU knows.
- The thin ice around the rim of the anvil (`anvilVeil`) is only drawn too. It throws no shadow, the light of the cloud does not know it, and its light is found once for a ray, at its mean distance. An overcast day does not have it.
- In the evening the lower part of the storm gets less of the sun than the haze of the day explains (`lowAir`). It stands for the small clouds and the humid air on the long way of the low sun, but its strength is chosen by look, about six times what the small clouds alone would take by an estimate. It has no color of its own, does not know where those clouds are, and is only on the drawn cloud: the light grid, the rain and the ground do not have it. With the sun higher than 25 degrees there is none.
- Under the right side of the anvil a thin fall of ice weakens a low sun (`ice`), 2.5e-4 1/m next to the anvil. The storm of the model has no rain and no ice there: it was added for the look, because the sun under the overhang made the air before a viewer white. It takes sunlight from the air, the ground, the rain and the cloud behind it through the light grid. It is not drawn itself, does not dim the disc of the sun, and the exposure does not know it. With the sun higher than 25 degrees there is none.
- On the folds at the rear of the storm the light that passes a fold is weakened by one tuned share (`folds`), not computed.
- Contrast and saturation of the whole picture are changed after the tone mapping, and shadows and lights are tinted, all of it by the height of the sun. The brightness on the screen does not follow from the light alone.

## Funnel, dust and debris

`src/storm/funnel.ts`, `src/render/funnel-nodes.ts`, `src/render/funnel-rays.ts`, `src/render/debris.ts`, `src/config/funnel.ts`

- In the picture the funnel is longer than its pressure allows: from `vm` = 44 m/s on it always stands on the ground. Moist air from the ground explains only a part of this. The wind, the pressure and the danger keep the calculated values, so the funnel does not show exactly where the pressure is low.
- A sunlit side of the funnel and the dust is painted with a tuned light, also where the cloud hides the sun and on days when the sun is behind the storm. The dark side is tuned too, and takes its hue from the light at the cloud beside it. With a high sun both are weaker, but the light side still gets 15% of the sunlight where about 2% would arrive.
- The width of the drawn funnel is not only that from the pressure: thin ones are drawn up to a quarter slimmer, wide ones open toward the cloud by a drawn share of 10 to 50%, those over about 1 km between the strongest winds are made wider at the ground and narrower at the cloud instead, and a tip in the air is pointed. The wind and the danger do not know this.
- The bands, wisps, waves and the tongues of dust are noise and waves that turn with the wind. They are not computed from the flow. The outline can only move a little, because the axis of the wind stays where it is.
- A rope has three bows of tuned sizes in drawn directions. They turn slowly at a constant rate and do not follow from the wind. It dissolves from the ground up and never breaks in the middle.
- The small vortices inside a wide tornado are in its wind and its pressure, but the picture does not show them. So the player cannot see where the strongest wind is, only that the tornado is wide.
- Around a wide tornado the wall cloud is made wider and level, so that the funnel fits under it, and the clear slot narrower. The mesocyclone keeps its size.
- The dust follows the wind of this moment. It does not drift away, settle, or stay in the air when the tornado gets weaker.
- Dust is that of a grass field everywhere: there is no map with bare fields yet. It is denser and a little warmer than the gray-brown that the research says for plants, because the author chose this look. The still thicker dust of bare soil exists in the code and is not used. There is one threshold of the wind for all fields, and rain does not hold the dust down.
- The way the detail moves is not a flow: two patterns turn with the wind and fade into each other every 4 s.
- The funnel and the dust throw no shadow on the ground, on the cloud or on each other. The funnel shades only itself, as a cylinder.
- The light of the sky at the horizon is added with one tuned height of the strip, also where rain or the cloud hides it. Light that goes through the dust is a tuned share of it.
- Light, haze and the share of the sun on the dust are taken once for a ray, in the middle of its way through the tornado.
- For a ray that goes up the funnel is before the cloud, and for one that goes down behind it. Pieces of cloud below the base in front of the funnel are drawn behind it.
- For the rain and for a channel of lightning the tornado is at one distance for each pixel, the mean of what the ray has met. Rain inside the dust counts as before or behind it. A flash lights the whole tornado as from its middle.
- The steps of the rain are shorter in front of the tornado than beside it, so a little more of the narrow shafts is found there.
- Debris is flat plates of three colors on tuned paths. They hit nothing, come from nowhere in particular and leave nothing on the ground. The dust has one distance for each pixel: a piece nearer than that is not covered by dust at all, and one farther away is behind all of it.

## Rain, hail and lightning in the picture

- The rain is lit by the cloud's formulas. Its own shadow is not followed: every place gets the light that comes through 1.8 km of rain as dense as there. Only the light of the open sky behind the storm knows all of the rain along the ray, by one tuned curve, the same for all places on it; near the sun thick rain is still 2 to 3 times too bright. There is no green light in hail.
- The rainbow is that of round drops, without waves. Real large drops are flat, which changes the bow from place to place, and small ones make supernumerary bows inside it; both are missing. All drops have one tuned blur, and hail counts as rain. The bow is 1.7 times as bright as the formula says. The light of the rain itself knows nothing of the bow. The streaks of rain near the camera do not show it.
- The shafts are noise and do not come from the model. The radar and the rain at the vehicle do not have them. The curtains have about a tenth more rain than the map, so that they let through as much light as the smooth rain would.
- The curtains read the map of the rain along a smooth curve between its cells, the radar and the rain at the vehicle along straight lines. So single peaks of the rain are a little lower in the picture.
- The shafts lean by one wind and the rotation of the mesocyclone. They do not follow gusts, the tornado or the downdraft.
- Rain high up at the side of the cloud is drawn as rain, though it would be ice. Only the rainbow knows it: it ends within 500 m below the height where the sounding of the day has 0 °C, and rain under about 0.1 mm/h has none. The rain cools the air, so real ice melts a little lower than that.
- A thin curtain hangs from the anvil down to the rain where the map has none. It is only drawn, straight above the rain at 3 to 4.5 km and not where the wind would have brought the snow from. The radar does not show it, and it throws no shadow. How far its strands are told apart follows the distance from the mesocyclone, by an estimate and not a measurement. They lean 0.75 to 1.75 m, less than half of what the wind and a fall of 3 m/s give, and all of them come from cells at 9.5 km, which move with the wind there. The shade of the anvil on them is a share by the height below it and not computed from the cloud.
- The heavy rain between the tower and a camera behind it is drawn much thinner than it is, or it would hide the foot of the tower. How thin depends on the place of the camera. The radar and the rain that one drives into have all of it.
- The snow under the anvil gets at most 0.65 of the direct sunlight near sunset and keeps some of its color, chosen by eye. Real snow in the same sunlight as the anvil has no such loss.
- The rim of the low cloud over the rain is wider than the rain below it. In the picture it dissolves there (`sheetRim`), but the light, the shadow and the cloud of the model still have all of it: it stands for the shadow of the rain, which the grid of the light does not know. So the picture lets a little of the sky through where `cloudAt` finds thick cloud, and the test "shows no sky through the cloud" fails there.
- Above the base the own shadow of the rain is made stronger by a tuned number (`highShadow`).
- The rain around the camera has the same density over 100 m. Its layers show faint steps in the grass. Streaks and stones do not hit anything: they fall through the ground and through objects, and nothing splashes, gets wet or turns white.
- One streak stands for many drops and is much more visible than a single one.
- The bands of rain around a wrapped tornado are a tuned pattern that turns as a whole. They do not come from the wind or from the drops, and the map of the rain does not know that a band has passed. They do not change the wind, the cloud or the tornado. The hail does not have them.
- The low cloud of an overcast day is only drawn. It does not weaken the heating of the ground, change the storm or give rain, and it moves with the storm, because it is placed by the distance from the mesocyclone.
- On an overcast day the rain before the bright strip at the horizon is lighter than the light of single photons says: about twice from far away, more near the storm. Otherwise the tornado would be lost before it. The light of the rain changes while the camera goes from 13 to 5.5 km from the mesocyclone, which has no cause in nature.
- More strikes than by chance fall behind the tornado as seen from the inflow side, for the look.
- The shadow of the storm on the haze is computed for the first 60 km. The light that comes to the shaded air from all sides is one tuned share near the ground, and left out within 8 to 30 km of the camera, so that the storm stays dark.
- The light of a flash in the cloud goes on into the rain and the snow by the distance from the flash and the height, not by the amount of rain on the way or by the shape of the cloud. So a drop also gets it where thick rain or cloud would keep it away. Only a dense strand gets less of it before a flash behind it, by its density at that place alone.
- The rate of lightning depends only on the CAPE and the phase of the mesocyclone. There is no charge, no jump of the rate before a tornado, and no lightning in the anvil far from the tower. The light is about 100 times too strong for a picture of 1/60 s.
- There are never two flashes in half a second, and what is on the screen is limited for people with epilepsy. A real storm flickers more.
- A branch that comes out of the cloud where its beginning is hidden is not drawn, though one can see such branches in photographs. In rain a line gets paler, but not wider.
- A stone of hail is a lit ball with a wavy outline. It is not a shape in space, throws no shadow, and turns with a constant speed.
- A channel is a random line. All of it appears at once, without the leader that comes before it. It has always the same brightness on the screen, some times that of white, though a real one is much brighter by night than what is around it. It does not look for high objects, and its light on the cloud comes from two points, not from its whole length. The cloud and the rain throw no shadows in it.
