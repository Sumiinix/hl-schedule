import schedule from "../samples/2/api_list_1.json" with { type: 'json' };
import { create } from "xmlbuilder2";

export class Schedule {
  constructor(interval) {
    this._interval = interval;
    this._elapsed = false;
    this._schedule = this._requestSchedule();
    this._rss == null;
    this._cache = new WeakMap();
    this._setTimer(interval);
  }

  async get(type) {
    switch (type) {
      case "rss2.0":
        return await this.getRSS();
      case "atom1.0":
        break;
      default:
        return await this._getOriginJson();
    }
  }

  _convertToDateObj(datetime) {
    // "YYYY/MM/DD hh:mm:ss" = match[1]/match[2]/match[3] match[4]
    const regex = /^(\d{4})\/(\d{2})\/(\d{2})\s(\d{2}:\d{2}:\d{2})/;
    const match = datetime.match(regex);
    return new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}.000+09:00`);
  }

  async getRSS(group="all") {
    const schedule = await this._getOriginJson();
    const rssChannel = create({ version: "1.0", encoding: "UTF-8"})
      .ele("rss", { version: "2.0", 
          "xmlns:atom": "http://www.w3.org/2005/Atom", 
          "xmlns:media": "http://search.yahoo.com/mrss/", 
          "xmlns:content": "http://purl.org/rss/1.0/modules/content/"})
        .ele("channel")
          .ele("title").txt("Hololive production schedule").up()
          .ele("link").txt("https://schedule.hololive.tv/").up()
          .ele("description").txt("Livestreams by VTubers affiliated with Hololive Production.").up()
          .ele("lastBuildDate").txt(new Date().toUTCString()).up()
          .ele("generator").txt("hl-schedule v0.0.1").up()
          .ele("docs").txt("https://www.rssboard.org/rss-specification").up()
          .ele("ttl").txt("15").up();

    schedule["dateGroupList"].toReversed().forEach( (date) => {
      date["videoList"].toReversed().forEach( (video) => {
        let item = rssChannel.ele('item');
        const title = `${video["isLive"] ? "🔴 " : ""}${video["name"]} - ${video["title"]}`;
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

        const genContentEncoded = () => {
          let collabo = "";
          video["collaboTalents"].forEach((talent) => {
            collabo = collabo.concat(`<div style="margin:3px;">
                  <div><img src="${talent["iconImageUrl"]}" alt="icon" /></div>
                  <div>${talent["name"]}</div>
                </div>`);
          });

          return `\
          <div>
            <a href="${video["url"]}">
              <img src="${video["thumbnail"]}" alt="thumbnail" />
            </a>
          </div>
          <div style="margin:3px;">
            <div><img src="${video["talent"]["iconImageUrl"]}" alt="avatar" /></div>
            <div>${video["talent"]["name"]}</div>
          </div>
          <div style="display:flex; flex-wrap:wrap;">${collabo}</div>`
        };

        item
          .ele("title").txt(title).up()
          .ele("link").txt(video["url"]).up()
          .ele("guid").txt(video["url"]).up()
          .ele("pubDate").txt(this._convertToDateObj(video["datetime"]).toUTCString()).up()
          // .ele("description").txt(genDescription()).up()
          .ele("media:content", { url: video["thumbnail"], medium: "image" }).up()
          // .ele("atom:content", { type: "xhtml" })
          //   .ele("xhtml:div", { "xmlns:xhtml": "http://www.w3.org/1999/xhtml" })
          //     .ele("xhtml:div")
          //       .ele("xhtml:a", { href: video["url"] })
          //         .ele("xhtml:img", { src: video["thumbnail"], alt: "thumbnail"}).up()
          //       .up()
          //     .up()
          //     .ele("xhtml:div", { style: "margin:3px;" })
          //       .ele("xhtml:div").ele("xhtml:img", { src: video["talent"]["iconImageUrl"], alt: "avatar" }).up().up()
          //       .ele("xhtml:div").txt(video["talent"]["name"]).up()
          //     .up()
          //   .up()
          // .up()
          .ele("content:encoded").dat(genContentEncoded()).up()
          .up().ele("atom:author")
            .ele("atom:name").txt(video["name"]).up();
        
        video["collaboTalents"].forEach( (talent) => {
          item.ele("atom:contributor")
            .ele("atom:name").txt(talent["name"]).up();
        });
      });
    });
    const rss = rssChannel.end({ prettyPrint: true });
    return rss;
  }

  _setTimer() {
    setTimeout(() => {
      this._elapsed = true;
    }, this._interval * 1000);
  }

  async _getOriginJson() {
    if (this._elapsed) {
      this._elapsed = false;
      this._setTimer();
      this._schedule = await this._requestSchedule();
      console.log("Getting new schedule");
      return this._schedule;
    } else {
      console.log("Return cached schedule");
      return this._schedule;
    }
  }

  async _requestSchedule() {
    return schedule;
  }
}

class XML {
  encodeText(str){
    return str.replace(/</g, '&#x3C;').replace(/>/g, '&#x3E;').replace(/&/g, '&#x26;').replace(/'/g, '&#x0027;').replace(/"/g, '&#x0022;');
  }
}
