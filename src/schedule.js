// import sample from "../samples/2/api_list_1.json" with { type: 'json' };
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { create } from "xmlbuilder2";

export class Schedule {
  constructor(config) {
    this._setConfig(config);
    this._buildRSS20 = this._asyncCacheDecorator(this._buildRSS20);
    this._buildAtom10 = this._asyncCacheDecorator(this._buildAtom10);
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

  static _parseDate(datetime) {
    // "YYYY/MM/DD hh:mm:ss" = match[1]/match[2]/match[3] match[4]
    const regex = /^(\d{4})\/(\d{2})\/(\d{2})\s(\d{2}:\d{2}:\d{2})/;
    const match = datetime.match(regex);
    return new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}.000+09:00`);
  }

  static _toRFC822(dateObj) {
    if (!dateObj) {
      return new Date().toUTCString();
    }
    return dateObj.toUTCString();
  }

  static _toISO8601(dateObj) {
    if (!dateObj) {
      return new Date().toISOString();
    }
    return dateObj.toISOString();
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
    // return sample;
    const req = await fetch(`https://schedule.hololive.tv/api/list/${this.apiVersion}`);
    if (!req.ok) {
      throw new Error(`[_requestSchedule()] Http Error: ${req.status}`);
    }
    const json = await req.json();
    console.log("[_requestSchedule()] Fetched schedule");
    
    return json;
  }

  _isFuture(date) {
    const delta = date - Date.now();
    return delta > 0 ? true : false;
  }

  _compareLive(a, b) {
    if (a["isLive"] == true && b["isLive"] == true) {
      return -(Schedule._parseDate(a["datetime"]) - Schedule._parseDate(b["datetime"]));
    } else if (a["isLive"] == true && b["isLive"] == false) {
      return -1;
    } else if (a["isLive"] == false && b["isLive"] == true) {
      return 1;
    } else {
      return 0;
    }
  }

  _sortVideo(dateGroupList) {
    const compareFuture = (a, b) => {
      // console.log(a)
      const aDateObj = Schedule._parseDate(a["datetime"]);
      const bDateObj = Schedule._parseDate(b["datetime"]);
      const aIsFuture = this._isFuture(aDateObj);
      const bIsFuture = this._isFuture(bDateObj);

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
    videos.sort(this._compareLive);

    return videos;
  }

  async _buildRSS20(schedule) {
    const root = create({ version: "1.0", encoding: "UTF-8"})
        .ele("rss", { version: "2.0", 
            "xmlns:atom": "http://www.w3.org/2005/Atom", 
            "xmlns:media": "http://search.yahoo.com/mrss/", 
            "xmlns:content": "http://purl.org/rss/1.0/modules/content/"});

    const channel = root.ele("channel")
        .ele("title").txt("Hololive production").up()
        .ele("link").txt("https://schedule.hololive.tv/").up()
        .ele("description").txt("Livestreams by VTubers affiliated with Hololive Production.").up()
        .ele("lastBuildDate").txt(Schedule._toRFC822()).up()
        .ele("generator").txt("hl-schedule").up()
        .ele("docs").txt("https://www.rssboard.org/rss-specification").up()
        .ele("ttl").txt(this._interval * 1000).up();

    this._sortVideo(schedule["dateGroupList"]).forEach( (video) => {
      const item = channel.ele('item');
      const live = video["isLive"] ? "🔴 " : "";
      const name = video["name"];
      const title = video["title"];
      const time = Schedule._parseDate(video["datetime"]);
      const isFutre = !video["isLive"] && this._isFuture(time) ? "📅 " : "";
      const itemTitle = `${isFutre}${live}${name} - ${title}`;

      const genDescription = () => {
        const collaboTalents = [];

        for (const collaboTalent of video["collaboTalents"]) {
          collaboTalents.push(collaboTalent["name"]);
        }

        let collaboStr = "";
        if (collaboTalents.length > 0) {
          collaboStr = " Collaboration with ";
          collaboStr = collaboStr.concat(collaboTalents.join(", "), '.');
        }

        return `by ${name}.${collaboStr}`
      };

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

      item.ele("title").txt(itemTitle).up()
          .ele("link").txt(video["url"]).up()
          .ele("guid").txt(video["url"]).up()
          .ele("pubDate").txt(Schedule._toRFC822(time)).up()
          .ele("description").txt(genDescription()).up()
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

  async _buildAtom10(schedule) {
    const root = create({ version: "1.0", encoding: "UTF-8" });
    const feed = root.ele("feed", { "xmlns": "http://www.w3.org/2005/Atom" })
        .ele("title").txt("Hololive production").up()
        .ele("subtitle").txt("Livestreams by VTubers affiliated with Hololive Production.").up()
        .ele("updated").txt(Schedule._toISO8601()).up()
        .ele("link", { "rel": "alternate", "type": "text/html", "href": "https://schedule.hololive.tv/" }).up()
        .ele("generator").txt("hl-schedule").up()

    this._sortVideo(schedule["dateGroupList"]).forEach( (video) => {
      const entry = feed.ele('entry');
      const live = video["isLive"] ? "🔴 " : "";
      const name = video["name"];
      const title = video["title"];
      const time = Schedule._parseDate(video["datetime"]);
      const isFutre = !video["isLive"] && this._isFuture(time) ? "📅 " : "";
      const itemTitle = `${isFutre}${live}${name} - ${title}`;

      const genDescription = () => {
        let collabo = "";

        if (video["collaboTalents"].length > 0) {
          collabo = " Collaboration with "
          const collaboTalents = [];
          for (const talent of video["collaboTalents"]) {
            collaboTalents.push(talent["name"]);
          }
          collabo = collabo.concat(collaboTalents.join(", "), '.');
        }

        return `by ${video["name"]}.${collabo}`
      };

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
        .ele("title").txt(itemTitle).up()
        .ele("link", { "rel": "alternate", "type": "text/html", "href": video["url"] } ).up()
        .ele("id").txt(video["url"]).up()
        .ele("published").txt(Schedule._toISO8601(time)).up()
        .ele("author")
          .ele("name").txt(video["name"]).up()
        .up()
        .ele("summary").txt(genDescription()).up();
      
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
}

class XML {
  encodeText(str){
    return str.replace(/</g, '&#x3C;').replace(/>/g, '&#x3E;').replace(/&/g, '&#x26;').replace(/'/g, '&#x0027;').replace(/"/g, '&#x0022;');
  }
}
