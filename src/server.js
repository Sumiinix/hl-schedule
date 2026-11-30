import { Schedule } from './schedule.js';
import Fastify from 'fastify';
import config from 'config';

const serverCfg = config.get('server');
const appCfg = config.get('app');
const listenCfg = {
  port: serverCfg.listen.port,
  host: serverCfg.listen.host,
  ipv6Only: serverCfg.listen.ipv6Only
};

if (appCfg["interval"] < 15) {
  throw new Error("The interval should be more than 15 minutes");
}

const schedule = new Schedule(appCfg);

const fastify = Fastify({
  logger: true
});

fastify.get('/rss/feed.xml', async (request, reply) => {
  reply.header('Content-Type', 'application/xml; charset=utf-8');
  return await schedule.get("rss2.0");
});

fastify.get('/rss/feed.rss', async (request, reply) => {
  reply.header('Content-Type', 'application/rss+xml; charset=utf-8');
  return await schedule.get("rss2.0");
});

fastify.get('/atom/feed.xml', async (request, reply) => {
  reply.header('Content-Type', 'application/atom+xml; charset=utf-8');
  return await schedule.get("atom1.0");
});

fastify.get('/atom/feed.atom', async (request, reply) => {
  reply.header('Content-Type', 'application/atom+xml; charset=utf-8');
  return await schedule.get("atom1.0");
});

const start = async () => {
  try {
    await fastify.listen(listenCfg);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

start();
