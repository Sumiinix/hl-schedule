import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { create } from "xmlbuilder2";

export class Schedule {
  constructor(config) {
    this._setConfig(config);
    this._buildRSS20 = this._asyncCacheDecorator(buildRSS20);
    this._buildAtom10 = this._asyncCacheDecorator(buildAtom10);
    this._state = { expired: false }
    this._schedule = this._schedulePromise(true);
  }

  _setConfig(config) {
    this.apiVersion = config["api_version"];
    if (this.apiVersion < 1 || isNaN(this.apiVersion - this.apiVersion)) {
      throw new Error(`Invalid config: app.api_version = ${this.apiVersion}`);
    }

    this._interval = config["interval"] * 60;
  }

  async _schedulePromise(init) {
    return new Promise(async (resolve, reject) => {
      if (init) {
        try {
          const saved = await readFile('.cache/schedule.json', { encoding: 'utf8' });
          const scheduleObj = JSON.parse(saved);
          this._previous = scheduleObj;
          if (scheduleObj["timestamp"]) {
            const delta = new Date() - new Date(scheduleObj["timestamp"]);
            if (delta < this._interval * 1000) {
              console.log("[_schedulePromise()] Returning from cached file");
              resolve(scheduleObj);
              this._expirationTimer();
              return;
            }
          }
        } catch {
          console.log("[_schedulePromise()] Getting first schedule.");
        }
      }

      let schedule;
      try {
        schedule = await this._requestSchedule();
      } catch (error) {
        console.log("[_schedulePromise()] this._requestSchedule() failed");
        if (this._previous) {
          console.log("[_schedulePromise()] Previous schedule returned.");
          resolve(this._previous);
        } else {
          console.log("[_schedulePromise()] Getting schedule failed.");
          reject(error);
        }
        this._expirationTimer(this._interval);
        return;
      }

      resolve(schedule);
      this._previous = schedule;

      mkdir('.cache', { recursive: true }).then( () => {
        schedule["timestamp"] = Date.now();
        writeFile('.cache/schedule.json', JSON.stringify(schedule), { encoding: 'utf8' });
      }).catch( (err) => {
        console.log("[_schedulePromise()] saving schedule failed.");
        console.log(err);
      });

      this._expirationTimer(this._interval);
    });
  }

  update() {
    if (!this._state.expired) {
      // console.log("Schedule.update(): no update");
      return;
    }
    console.log("[update()] updated")
    this._schedule = this._schedulePromise();
    this._state.expired = false;
    return;
  }

  getSchedule() {
    this.update();
    return this._schedule;
  }

  async get(type) {
    switch (type) {
      case "rss2.0": {
        const schedule = await this.getSchedule();
        return await this._buildRSS20(schedule);
      }
      case "atom1.0": {
        const schedule = await this.getSchedule();
        return await this._buildAtom10(schedule);
      }
      default:
        return await this.getSchedule();
    }
  }

  _asyncCacheDecorator(asyncFunc) {
    const cache = new WeakMap();

    return async function() {
      if (cache.has(this._schedule)) {
        console.log("[Schedule] Returning cached " + asyncFunc.name + "() !");
        return cache.get(this._schedule);
      }
      
      console.log("[Schedule] Running " + asyncFunc.name + "() !");
      const result = await asyncFunc.apply(this, arguments);

      cache.set(this._schedule, result);
      return result;
    }
  }

  _expirationTimer() {
    setTimeout(() => {
        this._state.expired = true;
        // console.log('schedule is expired');
      }, 
      this._interval * 1000
    );
  }

  async _requestSchedule() {
    const req = await fetch(`https://schedule.hololive.tv/api/list/${this.apiVersion}`);
    if (!req.ok) {
      throw new Error(`[_requestSchedule()] Http Error: ${req.status}`);
    }
    const json = await req.json();
    console.log("[_requestSchedule()] Fetched schedule");
    
    return json;
  }
}

class Datetime {
  static toRFC822(dateObj) {
    if (!dateObj) {
      return new Date().toUTCString();
    }
    return dateObj.toUTCString();
  }

  static toISO8601(dateObj) {
    if (!dateObj) {
      return new Date().toISOString();
    }
    return dateObj.toISOString();
  }
}

class Info {
  constructor(itemOfVideoList) {
    const video = itemOfVideoList;
    
    this.video = itemOfVideoList;
    this.dateObj = Info.asDateObj(video["datetime"]);
    this.dateRFC822 = Datetime.toRFC822(this.dateObj);
    this.dateISO8601 = Datetime.toISO8601(this.dateObj);
    this.isFutre = Info.isFuture(this.dateObj);
    this.fullTitle;
    this.desc;

    const live = video["isLive"] ? "🔴 " : "";
    const future = !video["isLive"] && this.isFutre ? "📅 " : "";
    this.fullTitle = `${future}${live}${video["name"]} - ${video["title"]}`;
    this.desc = this._genDescription();
  }

  _genDescription() {
    const collaboTalents = [];

    for (const collaboTalent of this.video["collaboTalents"]) {
      collaboTalents.push(collaboTalent["name"]);
    }

    let collaboStr = "";
    if (collaboTalents.length > 0) {
      collaboStr = " Collaboration with ";
      collaboStr = collaboStr.concat(collaboTalents.join(", "), '.');
    }

    return `by ${this.video["name"]}.${collaboStr}`
  }

  static asDateObj(datetime) {
    // "YYYY/MM/DD hh:mm:ss" = match[1]/match[2]/match[3] match[4]
    const regex = /^(\d{4})\/(\d{2})\/(\d{2})\s(\d{2}:\d{2}:\d{2})/;
    const match = datetime.match(regex);
    return new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}.000+09:00`);
  }

  static isFuture(dateObj) {
    const delta = dateObj - Date.now();
    return delta > 0 ? true : false;
  }
}

function sortVideo(dateGroupList) {
    const compareLive = function(a, b) {
      const aDateObj = Info.asDateObj(a["datetime"]);
      const bDateObj = Info.asDateObj(b["datetime"]);
      if (a["isLive"] == true && b["isLive"] == true) {
        return -(aDateObj - bDateObj);
      } else if (a["isLive"] == true && b["isLive"] == false) {
        return -1;
      } else if (a["isLive"] == false && b["isLive"] == true) {
        return 1;
      } else {
        return 0;
      }
    }

    const compareFuture = (a, b) => {
      const aDateObj = Info.asDateObj(a["datetime"]);
      const bDateObj = Info.asDateObj(b["datetime"]);
      const aIsFuture = Info.isFuture(aDateObj);
      const bIsFuture = Info.isFuture(bDateObj);

      if (aIsFuture && bIsFuture) {
        return aDateObj - bDateObj;
      } else if(aIsFuture && !bIsFuture) {
        return -1;
      } else if(!aIsFuture && bIsFuture) {
        return 1;
      } else {
        return 0;
      }
    }

    let videos = [];
    dateGroupList.toReversed().forEach( (date) => {
      videos = videos.concat(date["videoList"]);
    });

    videos.sort( compareFuture );
    videos.sort( compareLive );
    return videos;
}

async function buildRSS20(schedule) {
  const root = create({ version: "1.0", encoding: "UTF-8"})
      .ele("rss", { version: "2.0", 
          "xmlns:atom": "http://www.w3.org/2005/Atom", 
          "xmlns:media": "http://search.yahoo.com/mrss/", 
          "xmlns:content": "http://purl.org/rss/1.0/modules/content/"});

  const channel = root.ele("channel")
      .ele("title").txt("Hololive production").up()
      .ele("link").txt("https://schedule.hololive.tv/").up()
      .ele("description").txt("Livestreams by VTubers affiliated with Hololive Production.").up()
      .ele("lastBuildDate").txt(Datetime.toRFC822()).up()
      .ele("generator").txt("hl-schedule").up()
      .ele("docs").txt("https://www.rssboard.org/rss-specification").up()
      .ele("ttl").txt(this._interval * 1000).up();

  sortVideo(schedule["dateGroupList"]).forEach( (video) => {
    const info = new Info(video);
    const item = channel.ele('item');

    const genContentEncoded = () => {
      let collaboElems = "";
      video["collaboTalents"].forEach( (talent) => {
        const collabo = '<div style="margin:3px;">' +
                          `<div><img src="${talent["iconImageUrl"]}" alt="icon" /></div>` +
                          `<div>${talent["name"]}</div>` +
                        '</div>';
        collaboElems = collaboElems.concat(collabo);
      });

      return  `<div>` +
                `<a href="${video["url"]}">` +
                  `<img src="${video["thumbnail"]}" alt="thumbnail" />` +
                `</a>` +
              `</div>` +
              `<div style="margin:3px;">` +
                `<div><img src="${video["talent"]["iconImageUrl"]}" alt="avatar" /></div>` +
                `<div>${video["talent"]["name"]}</div>` +
              `</div>` +
              `<div style="display:flex; flex-wrap:wrap;">${collaboElems}</div>`;
    };

    item.ele("title").txt(info.fullTitle).up()
        .ele("link").txt(video["url"]).up()
        .ele("guid").txt(video["url"]).up()
        .ele("pubDate").txt(info.dateRFC822).up()
        .ele("description").txt(info.desc).up()
        .ele("media:content", { url: video["thumbnail"], medium: "image" }).up()
        .ele("content:encoded").dat(genContentEncoded()).up()
        .ele("atom:author")
          .ele("atom:name").txt(video["name"]).up()
        .up();
    
    video["collaboTalents"].forEach( (talent) => {
      item.ele("atom:contributor")
        .ele("atom:name").txt(talent["name"]).up();
    });
  });

  const rss = root.end({ prettyPrint: true });
  return rss;
}

async function buildAtom10(schedule) {
  const root = create({ version: "1.0", encoding: "UTF-8" });
  const feed = root.ele("feed", { "xmlns": "http://www.w3.org/2005/Atom" })
      .ele("title").txt("Hololive production").up()
      .ele("subtitle").txt("Livestreams by VTubers affiliated with Hololive Production.").up()
      .ele("updated").txt(Datetime.toISO8601()).up()
      .ele("link", { "rel": "alternate", "type": "text/html", "href": "https://schedule.hololive.tv/" }).up()
      .ele("generator").txt("hl-schedule").up()

  sortVideo(schedule["dateGroupList"]).forEach( (video) => {
    const info = new Info(video);
    const entry = feed.ele('entry');

    const appendContent = (entryContent) => {
      entryContent.ele("div")
                    .ele("a", { href: video["url"] })
                      .ele("img", { src: video["thumbnail"], alt: "thumbnail"}).up()
                    .up()
                  .up()
                  .ele("div", { style: "margin:3px;" })
                    .ele("div").ele("img", { src: video["talent"]["iconImageUrl"], alt: "avatar" }).up().up()
                    .ele("div").txt(video["talent"]["name"]).up()
                  .up();

      const collaboElem = entryContent.ele("div", { style: "display:flex; flex-wrap:wrap;"});
      video["collaboTalents"].forEach((talent) => {
        collaboElem.ele("div", { style: "margin:3px" })
                      .ele("div").ele("img", { src: talent["iconImageUrl"], alt: "icon" }).up().up()
                      .ele("div").txt(talent["name"]).up()
                    .up();
      });
    };

    entry
      .ele("title").txt(info.fullTitle).up()
      .ele("link", { "rel": "alternate", "type": "text/html", "href": video["url"] } ).up()
      .ele("id").txt(video["url"]).up()
      .ele("published").txt(info.dateISO8601).up()
      .ele("author")
        .ele("name").txt(video["name"]).up()
      .up()
      .ele("summary").txt(info.desc).up();
    
    const entryContent = entry.ele("content", { type: "xhtml" })
        .ele("div", { "xmlns": "http://www.w3.org/1999/xhtml" });
    appendContent(entryContent);
    
    video["collaboTalents"].forEach( (talent) => {
      entry.ele("contributor")
        .ele("name").txt(talent["name"]).up();
    });
  });
  const atom = root.end({ prettyPrint: true });
  return atom;
}

class XML {
  encodeText(str){
    return str.replace(/</g, '&#x3C;').replace(/>/g, '&#x3E;').replace(/&/g, '&#x26;').replace(/'/g, '&#x0027;').replace(/"/g, '&#x0022;');
  }
}
