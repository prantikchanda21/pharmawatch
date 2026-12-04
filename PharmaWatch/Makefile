.PHONY: migrate sample all test
migrate:
	npm run db:migrate
sample: migrate
	npm run data:sample
all: migrate
	npm run data:all
test:
	npm run typecheck && npm run lint && npm test
