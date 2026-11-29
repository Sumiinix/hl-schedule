import { Schedule } from './schedule.js';
import Fastify from 'fastify'

let schedule = new Schedule(15 * 60);

const fastify = Fastify({
  logger: true
});

fastify.get('/', async (request, reply) => {
  return await schedule.get();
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
    await fastify.listen({ port:8088 });
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

start();
