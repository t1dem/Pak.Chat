// Writes the icons a profile can have, with the words they are found by. Run it after changing the list:
//   node scripts/profile-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const read = (name) => JSON.parse(readFileSync(new URL(`../node_modules/lucide-static/${name}.json`, import.meta.url), 'utf8'))
const nodes = read('icon-nodes')
const tags = read('tags')

/** Shown in this order. Each line is a theme. */
const names = `
  user-round users-round baby contact-round id-card face-grinning venetian-mask hat-glasses ghost skull bot robot-arm
  briefcase-business building-complex landmark presentation handshake podium signature stamp scale gavel vote award medal trophy crown target flag goal
  house hotel castle school university hospital church mosque store factory warehouse tent lighthouse construction
  graduation-cap book-open library notebook newspaper pencil feather highlighter languages brain lightbulb puzzle shapes calculator pi sigma
  code terminal braces bug cpu circuit-board database server network git-branch webhook keyboard laptop monitor smartphone printer qr-code
  flask-conical microscope atom dna telescope magnet radar satellite orbit test-tube biohazard radiation
  wallet banknote coins credit-card piggy-bank bitcoin receipt vault chart-line chart-pie chart-column shopping-cart shopping-bag gift tag ticket
  palette paintbrush brush pen-tool spray-can camera aperture film clapperboard tv video projector drama wand-sparkles scissors spool
  eighth-notes headphones mic radio speaker guitar piano drum turntable cassette-tape megaphone rss audio-lines
  gamepad-2 joystick dices chess-knight club spade swords sword bow-arrow shield-half toy-brick ferris-wheel roller-coaster tic-tac-toe
  dumbbell biceps-flexed football basketball volleyball tennis-ball bowling boxing-glove person-running person-cycling person-swimming kayak ice-skate fishing-rod footprints
  heart heart-pulse stethoscope pill syringe bandage bone ear eye toothbrush bath bed hands-folded
  plane car bus train-front tram-front ship sailboat motorbike scooter truck tractor ambulance helicopter rocket hot-air-balloon fuel
  globe earth map map-pin compass signpost luggage backpack caravan tickets-plane umbrella parasol camcorder binoculars
  sun moon cloud cloud-rain cloud-lightning snowflake flame droplet waves-horizontal wind tornado rainbow mountain volcano galaxy star sparkles
  tree-pine tree-palm tree-deciduous leaf sprout flower-2 rose clover wheat shrub plant-pot
  dog cat bird fish rabbit squirrel turtle snail panda rat duck shrimp worm origami paw-print feather
  coffee cup-soda beer wine martini utensils chef-hat cooking-pot pizza hamburger sandwich soup salad egg-fried drumstick bowl-chopsticks croissant cookie cake-slice ice-cream-cone candy popcorn
  apple banana cherry grape citrus carrot avocado broccoli
  hammer wrench screwdriver drill axe pickaxe shovel paint-roller toolbox settings cog hard-hat ruler drafting-compass plug-zap flashlight
  sofa armchair lamp refrigerator washing-machine shower-head key-round lock shield fingerprint-pattern watch glasses shirt handbag gem diamond
  mail phone message-circle messages-circle send inbox bell calendar alarm-clock hourglass timer
  folder archive box package bookmark pin paperclip search link layers hash at-sign infinity zap bomb anchor ship-wheel recycle party-popper balloon candy-cane
`.split(/\s+/).filter(Boolean)

const unknown = names.filter((name) => !nodes[name])
if (unknown.length) console.warn(`Not in Lucide: ${unknown.join(', ')}`)

const icons = Object.fromEntries(
  [...new Set(names)].filter((name) => nodes[name]).map((name) => [
    name,
    { node: nodes[name], words: [...new Set([name, ...(tags[name] ?? [])].join(' ').toLowerCase().split(/[\s-]+/))].join(' ') },
  ]),
)
writeFileSync(new URL('../src/renderer/src/profile-icons.json', import.meta.url), `${JSON.stringify(icons)}\n`)
console.log(`${Object.keys(icons).length} icons`)
